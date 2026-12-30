import { create, fromBinary, hasExtension, getExtension, setExtension, toBinary } from '@bufbuild/protobuf';
import type { GenExtension } from '@bufbuild/protobuf/codegenv2';

import {
  Command_AcceptDraw_ext,
  Command_AddTestPlayer_ext,
  Command_ChangeZoneProperties_ext,
  Command_Concede_ext,
  Command_DeckSelect_ext,
  Command_DumpZone_ext,
  Command_GameSay_ext,
  Command_Judge_ext,
  Command_JudgeSchema,
  Command_KickFromGame_ext,
  Command_LeaveGame_ext,
  Command_MoveCard_ext,
  Command_OfferDraw_ext,
  Command_ProposeShortcut_ext,
  Command_ReadyStart_ext,
  Command_RemoveTestPlayer_ext,
  Command_RevealCards_ext,
  Command_RevealRandomCards_ext,
  Command_RewindVote_ext,
  Command_SetCardPrinting_ext,
  Command_SetFreeformBattlefield_ext,
  Command_SetPhaseStops_ext,
  Command_SetPlayerOrder_ext,
  Command_SetPlaymat_ext,
  Command_SetSideboardLock_ext,
  Command_SetSideboardPlan_ext,
  Command_StopShortcut_ext,
  Command_Unconcede_ext,
  CommandContainerSchema,
  GameCommandSchema,
  SessionCommandSchema,
  RoomCommandSchema,
  ModeratorCommandSchema,
  AdminCommandSchema,
  DeveloperCommandSchema,
  ServerMessageSchema,
  ServerMessage_MessageType,
  type Response,
  type CommandContainer,
  type GameCommand,
  type SessionCommand,
  type RoomCommand,
  type ModeratorCommand,
  type AdminCommand,
  type DeveloperCommand,
  type ServerMessage,
  type GameEventContainer,
  type SessionEvent,
  type RoomEvent,
} from '../generated';
import { ZoneName } from '../zoneNames';

import type { GameExtensionRegistry } from '../events/game';
import type { RoomExtensionRegistry } from '../events/room';
import type { SessionExtensionRegistry } from '../events/session';
import type { GameEventMeta, ReplayEventOptions } from '../types/WebSocketConfig';
import type { LatencyStats } from '../types/LatencyStats';
import { CommandFailure, type CommandOptions, handleFailure, handleResponse } from './command-options';
import { LatencyTracker } from './LatencyTracker';

export interface SocketTransport {
  send(data: Uint8Array): void;
  isOpen(): boolean;
}

export interface EventRegistries {
  game: GameExtensionRegistry;
  room: RoomExtensionRegistry;
  session: SessionExtensionRegistry;
}

// One game command in a batch. `judgeTargetId` undefined sends it bare; when set,
// the command nests inside a Command_Judge for that owner (entries sharing a
// target are grouped into a single judge wrapper). See sendGameCommands.
export interface GameCommandEntry<V = unknown> {
  ext: GenExtension<GameCommand, V>;
  value: V;
  judgeTargetId?: number;
}

export const DEFAULT_COMMAND_TIMEOUT_MS = 18_000;

function setOrDelete(map: Map<number, number>, key: number, value: number | undefined): void {
  if (value === undefined) {
    map.delete(key);
  } else {
    map.set(key, value);
  }
}

// Game commands the server only takes from the sender's own seat (Autotrice/autotrice#2325): a container carrying
// one of them must not name a test player in acting_player_id, or the server refuses the whole container.
const OWN_SEAT_ONLY_COMMANDS: ReadonlySet<GenExtension<GameCommand, unknown>> = new Set<GenExtension<GameCommand, unknown>>([
  Command_LeaveGame_ext,
  Command_KickFromGame_ext,
  Command_Judge_ext,
  Command_AddTestPlayer_ext,
  Command_RemoveTestPlayer_ext,
] as GenExtension<GameCommand, unknown>[]);

// Turn control (CR 722): while acting as the player whose turn the own seat controls, these stay the user's own
// choices and are sent from the own seat (so are the OWN_SEAT_ONLY_COMMANDS)...
const OWN_CHOICES_WHILE_CONTROLLING: ReadonlySet<GenExtension<GameCommand, unknown>> = new Set([
  Command_GameSay_ext,
  Command_Concede_ext,
  Command_Unconcede_ext,
] as GenExtension<GameCommand, unknown>[]);

// ...and these are not sent at all: the server refuses them for a controlled player, and sending them from the own
// seat instead would apply them to the wrong one.
const REFUSED_WHILE_CONTROLLING: ReadonlySet<GenExtension<GameCommand, unknown>> = new Set([
  Command_DumpZone_ext,
  Command_OfferDraw_ext,
  Command_AcceptDraw_ext,
  Command_RewindVote_ext,
  Command_ProposeShortcut_ext,
  Command_StopShortcut_ext,
  Command_SetPhaseStops_ext,
  Command_SetPlaymat_ext,
  Command_SetFreeformBattlefield_ext,
  Command_SetCardPrinting_ext,
  Command_SetSideboardPlan_ext,
  Command_SetSideboardLock_ext,
  Command_DeckSelect_ext,
  Command_ReadyStart_ext,
  Command_SetPlayerOrder_ext,
] as GenExtension<GameCommand, unknown>[]);

// Zone commands the server refuses for a controlled player when they name the sideboard (CR 722.5).
const ZONE_NAMES: ReadonlyArray<[GenExtension<GameCommand, unknown>, (value: Record<string, unknown>) => unknown[]]> = [
  [Command_RevealCards_ext as GenExtension<GameCommand, unknown>, (value) => [value.zoneName]],
  [Command_RevealRandomCards_ext as GenExtension<GameCommand, unknown>, (value) => [value.zoneName]],
  [Command_MoveCard_ext as GenExtension<GameCommand, unknown>, (value) => [value.startZone, value.targetZone]],
  [Command_ChangeZoneProperties_ext as GenExtension<GameCommand, unknown>, (value) => [value.zoneName]],
];

function refusedWhileControlling({ ext, value }: GameCommandEntry): boolean {
  const command = ext as GenExtension<GameCommand, unknown>;
  return REFUSED_WHILE_CONTROLLING.has(command)
    || ZONE_NAMES.some(([zoneCommand, names]) =>
      zoneCommand === command && names(value as Record<string, unknown>).includes(ZoneName.SIDEBOARD));
}

export const LATENCY_STATS_INTERVAL_MS = 1000;

export type LatencyStatsListener = (stats: LatencyStats, samplesMs: number[]) => void;

interface PendingCommand {
  onResponse: (response: Response) => void;
  onFailure?: (failure: CommandFailure) => void;
  timer: ReturnType<typeof setTimeout>;
  sentAt: number;
}

export class ProtobufService {
  private cmdId = 0;
  private pendingCommands = new Map<number, PendingCommand>();
  private latency = new LatencyTracker();
  private lastLatencyEmitAt: number | null = null;
  // Admin test players (Autotrice/autotrice#2325): the seat each game's commands act as, when it is not the
  // sender's own. Absent: the sender's own seat.
  private actingPlayers = new Map<number, number>();
  // Turn control (CR 722): the user's own seat in each joined game, and the seat whose turn it controls.
  private ownSeats = new Map<number, number>();
  private turnControlledSeats = new Map<number, number>();

  constructor(
    private transport: SocketTransport,
    private events: EventRegistries,
    private commandTimeoutMs = DEFAULT_COMMAND_TIMEOUT_MS,
    private onLatencyStats?: LatencyStatsListener,
  ) {}

  public resetCommands() {
    const pending = [...this.pendingCommands.values()];
    this.pendingCommands.clear();
    this.clearLatencyStats();
    // The session ended: every joined game's seats go with it (a rejoin sets them again from Event_GameJoined).
    this.clearAllSeats();

    for (const command of pending) {
      clearTimeout(command.timer);
    }
    for (const command of pending) {
      try {
        command.onFailure?.(CommandFailure.Disconnected);
      } catch (error) {
        console.error('Command reset callback failed:', error);
      }
    }
  }

  /** Acts as `playerId` (a test player the user controls) in this game; undefined acts as the user's own seat. */
  public setActingPlayer(gameId: number, playerId: number | undefined): void {
    setOrDelete(this.actingPlayers, gameId, playerId);
  }

  /** The test player this game's commands act as, or undefined for the user's own seat. */
  public getActingPlayer(gameId: number): number | undefined {
    return this.actingPlayers.get(gameId);
  }

  public setOwnSeat(gameId: number, playerId: number | undefined): void {
    setOrDelete(this.ownSeats, gameId, playerId);
  }

  public getOwnSeat(gameId: number): number | undefined {
    return this.ownSeats.get(gameId);
  }

  /** The player whose turn the own seat controls (CR 722), or undefined. */
  public setTurnControlledSeat(gameId: number, playerId: number | undefined): void {
    setOrDelete(this.turnControlledSeats, gameId, playerId);
  }

  public getTurnControlledSeat(gameId: number): number | undefined {
    return this.turnControlledSeats.get(gameId);
  }

  /** Forgets this game's own seat, acting seat and turn-controlled seat (the user left it, was kicked, or it closed). */
  public clearGameSeats(gameId: number): void {
    this.actingPlayers.delete(gameId);
    this.ownSeats.delete(gameId);
    this.turnControlledSeats.delete(gameId);
  }

  /** Forgets the seats of every game (the session ended). */
  public clearAllSeats(): void {
    this.actingPlayers.clear();
    this.ownSeats.clear();
    this.turnControlledSeats.clear();
  }

  public sendGameCommand<V, R = unknown>(
    gameId: number,
    ext: GenExtension<GameCommand, V>,
    value: V,
    options?: CommandOptions<R>
  ): void {
    this.sendGameCommands(gameId, [{ ext, value, judgeTargetId: options?.judgeTargetId }], options);
  }

  // Sends many game commands in ONE CommandContainer (one cmd_id, one server
  // response), mirroring Cockatrice's prepareGameCommand(commandList). Bare
  // entries ride directly in the container; judge-targeted entries are grouped
  // by target into one Command_Judge wrapper each (its game_command field is
  // repeated). Used for bulk card actions on a multi-selection.
  public sendGameCommands<R = unknown>(
    gameId: number,
    entries: ReadonlyArray<GameCommandEntry>,
    options?: CommandOptions<R>
  ): void {
    if (entries.length === 0) {
      return;
    }

    const gameCommand = this.createGameCommands(entries);

    // A single bare command keeps its own type name (legacy single-command
    // callers); anything batched is labelled generically for response logging.
    const typeName = entries.length === 1 && entries[0].judgeTargetId === undefined
      ? entries[0].ext.typeName
      : 'GameCommand[batch]';

    const cmd = create(CommandContainerSchema, { gameId, gameCommand });
    // An explicit actingPlayerId (null: the own seat) wins over the game's current acting seat.
    const acting = options?.actingPlayerId !== undefined ? options.actingPlayerId : this.actingPlayers.get(gameId);
    let ownSeatOnly = entries.some((entry) => entry.judgeTargetId !== undefined || OWN_SEAT_ONLY_COMMANDS.has(entry.ext));
    if (acting != null && acting === this.turnControlledSeats.get(gameId)) {
      ownSeatOnly ||= entries.every((entry) => OWN_CHOICES_WHILE_CONTROLLING.has(entry.ext));
      if (!ownSeatOnly && entries.some(refusedWhileControlling)) {
        if (options) {
          handleFailure(typeName, CommandFailure.NotSent, options);
        }
        return;
      }
    }
    if (acting != null && !ownSeatOnly) {
      cmd.actingPlayerId = acting;
    }
    this.dispatchCommand(typeName, cmd, options);
  }

  // Builds the top-level GameCommand[] for a CommandContainer: bare entries ride
  // directly; judge-targeted entries are grouped by target into one Command_Judge
  // wrapper each. Mirrors Cockatrice's prepareGameCommand(commandList).
  private createGameCommands(entries: ReadonlyArray<GameCommandEntry>): GameCommand[] {
    const gameCommand: GameCommand[] = [];
    const judgeGroups = new Map<number, GameCommand[]>();

    for (const entry of entries) {
      const gameCmd = create(GameCommandSchema);
      setExtension(gameCmd, entry.ext, entry.value);
      if (entry.judgeTargetId === undefined) {
        gameCommand.push(gameCmd);
      } else {
        const group = judgeGroups.get(entry.judgeTargetId);
        if (group) {
          group.push(gameCmd);
        } else {
          judgeGroups.set(entry.judgeTargetId, [gameCmd]);
        }
      }
    }

    for (const [targetId, cmds] of judgeGroups) {
      gameCommand.push(this.createJudgeCommand(targetId, cmds));
    }
    return gameCommand;
  }

  // Nests a list of game commands under a Command_Judge so the server runs them
  // as targetId. Command_Judge.game_command is repeated, so one wrapper carries
  // every command for that owner.
  private createJudgeCommand(targetId: number, gameCommands: GameCommand[]): GameCommand {
    const judgeCmd = create(GameCommandSchema);
    setExtension(judgeCmd, Command_Judge_ext, create(Command_JudgeSchema, {
      targetId, gameCommand: gameCommands,
    }));
    return judgeCmd;
  }

  public sendRoomCommand<V, R = unknown>(
    roomId: number,
    ext: GenExtension<RoomCommand, V>,
    value: V,
    options?: CommandOptions<R>
  ): void {
    const roomCmd = create(RoomCommandSchema);
    setExtension(roomCmd, ext, value);
    const cmd = create(CommandContainerSchema, { roomId, roomCommand: [roomCmd] });
    this.dispatchCommand(ext.typeName, cmd, options);
  }

  public sendSessionCommand<V, R = unknown>(
    ext: GenExtension<SessionCommand, V>,
    value: V,
    options?: CommandOptions<R>
  ): void {
    const sesCmd = create(SessionCommandSchema);
    setExtension(sesCmd, ext, value);
    const cmd = create(CommandContainerSchema, { sessionCommand: [sesCmd] });
    this.dispatchCommand(ext.typeName, cmd, options);
  }

  public sendModeratorCommand<V, R = unknown>(
    ext: GenExtension<ModeratorCommand, V>,
    value: V,
    options?: CommandOptions<R>
  ): void {
    const modCmd = create(ModeratorCommandSchema);
    setExtension(modCmd, ext, value);
    const cmd = create(CommandContainerSchema, { moderatorCommand: [modCmd] });
    this.dispatchCommand(ext.typeName, cmd, options);
  }

  public sendAdminCommand<V, R = unknown>(
    ext: GenExtension<AdminCommand, V>,
    value: V,
    options?: CommandOptions<R>
  ): void {
    const adminCmd = create(AdminCommandSchema);
    setExtension(adminCmd, ext, value);
    const cmd = create(CommandContainerSchema, { adminCommand: [adminCmd] });
    this.dispatchCommand(ext.typeName, cmd, options);
  }

  public sendDeveloperCommand<V, R = unknown>(
    ext: GenExtension<DeveloperCommand, V>,
    value: V,
    options?: CommandOptions<R>
  ): void {
    const devCmd = create(DeveloperCommandSchema);
    setExtension(devCmd, ext, value);
    const cmd = create(CommandContainerSchema, { developerCommand: [devCmd] });
    this.dispatchCommand(ext.typeName, cmd, options);
  }

  private dispatchCommand<R>(typeName: string, cmd: CommandContainer, options?: CommandOptions<R>): void {
    const sent = this.sendCommand(
      cmd,
      raw => options && handleResponse(typeName, raw, options),
      failure => options && handleFailure(typeName, failure, options, Number(cmd.cmdId)),
      options?.timeoutMs,
    );

    if (!sent && options) {
      handleFailure(typeName, CommandFailure.NotSent, options);
    }
  }

  public sendCommand(
    cmd: CommandContainer,
    callback: (raw: Response) => void,
    onFailure?: (failure: CommandFailure) => void,
    timeoutMs = this.commandTimeoutMs,
  ): boolean {
    if (!this.transport.isOpen()) {
      return false;
    }

    const cmdId = ++this.cmdId;
    cmd.cmdId = BigInt(cmdId);
    const timer = setTimeout(() => this.expireCommand(cmdId), timeoutMs);
    this.pendingCommands.set(cmdId, { onResponse: callback, onFailure, timer, sentAt: performance.now() });
    this.transport.send(toBinary(CommandContainerSchema, cmd));
    return true;
  }

  private expireCommand(cmdId: number): void {
    const command = this.pendingCommands.get(cmdId);
    if (!command) {
      return;
    }
    this.pendingCommands.delete(cmdId);
    command.onFailure?.(CommandFailure.Timeout);
  }

  public handleMessageEvent({ data }: MessageEvent): void {
    try {
      const uint8msg = new Uint8Array(data);
      const msg: ServerMessage = fromBinary(ServerMessageSchema, uint8msg);

      if (msg) {
        switch (msg.messageType) {
          case ServerMessage_MessageType.RESPONSE:
            this.processServerResponse(msg.response);
            break;
          case ServerMessage_MessageType.ROOM_EVENT:
            this.processRoomEvent(msg.roomEvent);
            break;
          case ServerMessage_MessageType.SESSION_EVENT:
            this.processSessionEvent(msg.sessionEvent);
            break;
          case ServerMessage_MessageType.GAME_EVENT_CONTAINER:
            this.processGameEvent(msg.gameEventContainer);
            break;
          default:
            console.warn('Unknown message type:', msg);
            break;
        }
      }
    } catch (err) {
      console.error('Processing failed:', err);
    }
  }

  private processServerResponse(response: Response | undefined) {
    if (!response) {
      return;
    }
    const cmdId = Number(response.cmdId);
    const command = this.pendingCommands.get(cmdId);

    if (!command) {
      return;
    }
    this.pendingCommands.delete(cmdId);
    clearTimeout(command.timer);
    this.recordLatency(command);
    command.onResponse(response);
  }

  private recordLatency(command: PendingCommand): void {
    const now = performance.now();
    this.latency.addSample(Math.round(now - command.sentAt));
    if (this.lastLatencyEmitAt === null || now - this.lastLatencyEmitAt >= LATENCY_STATS_INTERVAL_MS) {
      this.lastLatencyEmitAt = now;
      this.onLatencyStats?.(this.latency.stats(), this.latency.recentSamples());
    }
  }

  private clearLatencyStats(): void {
    this.latency.clear();
    this.lastLatencyEmitAt = null;
    this.onLatencyStats?.(this.latency.stats(), []);
  }

  private processRoomEvent(event: RoomEvent | undefined) {
    if (!event) {
      return;
    }
    for (const [ext, handler] of this.events.room) {
      if (hasExtension(event, ext)) {
        handler(getExtension(event, ext), event);
        return;
      }
    }
  }

  private processSessionEvent(event: SessionEvent | undefined) {
    if (!event) {
      return;
    }
    for (const [ext, handler] of this.events.session) {
      if (hasExtension(event, ext)) {
        handler(getExtension(event, ext), undefined);
        return;
      }
    }
  }

  public replayGameEventContainer(container: GameEventContainer, gameId: number, options?: ReplayEventOptions): void {
    this.dispatchGameEvents(container, gameId, options);
  }

  private processGameEvent(container: GameEventContainer | undefined): void {
    if (!container) {
      return;
    }
    this.dispatchGameEvents(container, container.gameId ?? -1);
  }

  private dispatchGameEvents(container: GameEventContainer, gameId: number, replayOptions?: ReplayEventOptions): void {
    if (!container.eventList?.length) {
      return;
    }

    const { context, secondsElapsed, forcedByJudge } = container;

    for (const event of container.eventList) {
      const meta: GameEventMeta = {
        gameId,
        playerId: event.playerId ?? -1,
        context,
        secondsElapsed: secondsElapsed ?? 0,
        forcedByJudge: forcedByJudge ?? 0,
        replayOptions,
      };

      for (const [ext, handler] of this.events.game) {
        if (hasExtension(event, ext)) {
          try {
            handler(getExtension(event, ext), meta);
          } catch (error) {
            // One failing handler must not drop the rest of the container, or the client desyncs.
            console.error('Game event handler failed', error);
          }
          break;
        }
      }
    }
  }
}
