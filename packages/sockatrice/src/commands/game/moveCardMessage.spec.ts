import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isFieldSet } from '@bufbuild/protobuf';
import { Command_MoveCard_Intent, Command_MoveCardSchema } from '../../generated';
import { moveCardMessage } from './moveCardMessage';

const intentOf = (startZone: string, targetZone: string, intent?: Command_MoveCard_Intent) => {
  const message = moveCardMessage({ startZone, targetZone, ...(intent !== undefined && { intent }) });
  return isFieldSet(message, Command_MoveCardSchema.field.intent) ? message.intent : undefined;
};

describe('moveCardMessage', () => {
  it.each(['hand', 'command', 'grave', 'rfg', 'deck', 'sb'])('says a card put onto the stack from %s is cast', (zone) => {
    expect(intentOf(zone, 'stack')).toBe(Command_MoveCard_Intent.CAST);
  });

  it.each([
    ['hand', 'rfg'],
    ['deck', 'rfg'],
    ['sb', 'hand'],
    ['hand', 'table'],
    ['command', 'table'],
    ['stack', 'stack'],
    ['table', 'stack'],
    ['stack', 'table'],
  ])('sends no intent for a plain move from %s to %s', (from, to) => {
    expect(intentOf(from, to)).toBeUndefined();
  });

  it('keeps the intent the caller names', () => {
    expect(intentOf('hand', 'rfg', Command_MoveCard_Intent.PLOT)).toBe(Command_MoveCard_Intent.PLOT);
    expect(intentOf('deck', 'stack', Command_MoveCard_Intent.NONE)).toBe(Command_MoveCard_Intent.NONE);
  });

  it('is the only place that builds a Command_MoveCard', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const builders = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
      .filter((file) => readFileSync(join(dir, file), 'utf8').includes('Command_MoveCardSchema'));
    expect(builders).toEqual(['moveCardMessage.ts']);
  });
});
