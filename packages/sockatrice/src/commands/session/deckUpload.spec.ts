vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { Mock } from 'vitest';
import { WebClient } from '../../WebClient';
import {
  Command_DeckUpload_ext,
  Response_DeckUpload_ext,
  Response_ResponseCode,
  ServerInfo_DeckStorage_FileSchema,
  ServerInfo_DeckStorage_TreeItemSchema,
} from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { CommandFailure } from '../../types/CommandFailure';

import { deckUpload } from './deckUpload';

const { invokeOnSuccess, invokeOnError } = makeCallbackHelpers(
  WebClient.instance.protobuf.sendSessionCommand as Mock,
);

describe('deckUpload', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends exactly one Command_DeckUpload with the deck and its metadata', () => {
    deckUpload('/path/deck.cod', 7, '<cockatrice_deck/>', true, 'WUBRG');

    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledTimes(1);
    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledWith(
      Command_DeckUpload_ext,
      expect.objectContaining({
        path: '/path/deck.cod',
        deckId: 7,
        deckList: '<cockatrice_deck/>',
        isPublic: true,
        colorIdentity: 'WUBRG',
      }),
      expect.objectContaining({
        responseExt: Response_DeckUpload_ext,
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });

  it('routes the uploaded file with its stored color identity and correlation id', () => {
    deckUpload('/path', 1, '<deck/>', undefined, 'gGuX', 'import-a');

    invokeOnSuccess({
      newFile: create(ServerInfo_DeckStorage_TreeItemSchema, {
        id: 3,
        name: 'My deck',
        file: create(ServerInfo_DeckStorage_FileSchema),
      }),
    });

    expect(WebClient.instance.response.session.uploadServerDeck).toHaveBeenCalledWith(
      '/path',
      expect.objectContaining({
        id: 3,
        name: 'My deck',
        file: expect.objectContaining({ colorIdentity: 'GU' }),
      }),
      'import-a',
    );
  });

  it('keeps the server item as-is when it carries no file payload', () => {
    deckUpload('/path', 1, '<deck/>', undefined, 'WUBRG');

    const newFile = { id: 4, name: 'folder' };
    invokeOnSuccess({ newFile });

    expect(WebClient.instance.response.session.uploadServerDeck).toHaveBeenCalledWith('/path', newFile);
  });

  it('does not upload when the response carries no new file', () => {
    deckUpload('/path', 1, '<deck/>');

    invokeOnSuccess({});

    expect(WebClient.instance.response.session.uploadServerDeck).not.toHaveBeenCalled();
  });

  it('reports the mapped failure with the path and correlation id', () => {
    deckUpload('/path', 1, '<deck/>', undefined, undefined, 'import-b');

    invokeOnError(Response_ResponseCode.RespInternalError, {}, CommandFailure.Timeout);

    expect(WebClient.instance.response.session.deckUploadFailed).toHaveBeenCalledWith(
      '/path', Response_ResponseCode.RespInternalError, CommandFailure.Timeout, 'import-b',
    );
  });

  it('passes an absent transport failure through untouched', () => {
    deckUpload('/path', 1, '<deck/>');

    invokeOnError(Response_ResponseCode.RespContextError);

    expect(WebClient.instance.response.session.deckUploadFailed).toHaveBeenCalledWith(
      '/path', Response_ResponseCode.RespContextError, undefined,
    );
  });
});
