import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageUp, RefreshCw, Trash2 } from 'lucide-react';

import { server } from '@cockatrice/datatrice';
import { PROXY_ART_HEIGHT, PROXY_ART_WIDTH, type UploadProxyArtResult } from '@cockatrice/sockatrice';
import { AuthGuard, Button, IconButton, PageTitle, TextInput } from '@app/components';
import { Layout } from '@app/feature-wrappers/layout';
import { useAppSelector } from '@app/store';

import { ACCEPTED_TYPES, localRefusal, readFileFacts, suggestCardName, type LocalRefusal } from './proxyArtFile';
import { useProxyArt } from './useProxyArt';

const LOCAL_REFUSAL_KEYS = {
  type: 'ProxyArt.refusal.type',
  size: 'ProxyArt.refusal.size',
  dimensions: 'ProxyArt.refusal.dimensions',
  unreadable: 'ProxyArt.refusal.unreadable',
} as const satisfies Record<LocalRefusal, string>;

const UPLOAD_OUTCOME_KEYS = {
  ok: 'ProxyArt.outcome.ok',
  'not-an-image': 'ProxyArt.outcome.notAnImage',
  'wrong-size': 'ProxyArt.outcome.wrongSize',
  'too-large': 'ProxyArt.outcome.tooLarge',
  'bad-card-name': 'ProxyArt.outcome.badCardName',
  'limit-reached': 'ProxyArt.outcome.limitReached',
  failed: 'ProxyArt.outcome.failed',
  unavailable: 'ProxyArt.outcome.unavailable',
} as const satisfies Record<UploadProxyArtResult['kind'], string>;

interface Picked {
  file: File;
  previewUrl: string;
  refusal: LocalRefusal | null;
}

export const ProxyArtContent = () => {
  const { t } = useTranslation();
  const { items, limit, listState, thumbnails, refresh, upload, remove } = useProxyArt();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [cardName, setCardName] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<UploadProxyArtResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileId = useId();

  useEffect(() => () => {
    if (picked) {
      URL.revokeObjectURL(picked.previewUrl);
    }
  }, [picked]);

  const onPick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setOutcome(null);
    if (!file) {
      setPicked(null);
      return;
    }
    const facts = await readFileFacts(file);
    setPicked({ file, previewUrl: URL.createObjectURL(file), refusal: localRefusal(facts) });
    if (!cardName.trim()) {
      setCardName(suggestCardName(file.name));
    }
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!picked || picked.refusal || !cardName.trim()) {
      return;
    }
    setBusy(true);
    const bytes = new Uint8Array(await picked.file.arrayBuffer());
    const result = await upload(cardName, bytes);
    setBusy(false);
    setOutcome(result);
    if (result.kind === 'ok') {
      setPicked(null);
      setCardName('');
      if (fileInput.current) {
        fileInput.current.value = '';
      }
    }
  };

  const canUpload = !!picked && !picked.refusal && cardName.trim().length > 0 && !busy;
  const outcomeText = outcome
    ? t(UPLOAD_OUTCOME_KEYS[outcome.kind], {
      limit: outcome.kind === 'limit-reached' || outcome.kind === 'ok' ? outcome.limit : limit,
    })
    : null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-bg-base" data-testid="proxy-art">
      <PageTitle
        title={t('ProxyArt.title')}
        subtitle={t('ProxyArt.subtitle', { width: PROXY_ART_WIDTH, height: PROXY_ART_HEIGHT })}
        actions={(
          <IconButton label={t('ProxyArt.refresh')} onClick={() => void refresh()} disabled={listState === 'loading'}>
            <RefreshCw size={15} aria-hidden />
          </IconButton>
        )}
      />
      <form onSubmit={onSubmit} className="mx-pad mb-4 flex flex-wrap items-start gap-4 rounded-ui border border-border-subtle p-4">
        <div className="flex min-w-[240px] flex-1 flex-col gap-3">
          <label htmlFor={fileId} className="text-[12px] font-medium text-text-secondary">{t('ProxyArt.file')}</label>
          <input
            id={fileId}
            ref={fileInput}
            type="file"
            accept={ACCEPTED_TYPES.join(',')}
            onChange={(event) => void onPick(event)}
            className="text-[13px] text-text-primary"
          />
          <TextInput
            icon={null}
            label={t('ProxyArt.cardName')}
            value={cardName}
            maxLength={200}
            onChange={(event) => setCardName(event.target.value)}
          />
          {picked?.refusal && (
            <p role="alert" className="text-[12px] text-danger">
              {t(LOCAL_REFUSAL_KEYS[picked.refusal], { width: PROXY_ART_WIDTH, height: PROXY_ART_HEIGHT })}
            </p>
          )}
          {outcomeText && (
            <p
              role={outcome?.kind === 'ok' ? 'status' : 'alert'}
              className={outcome?.kind === 'ok' ? 'text-[12px] text-success' : 'text-[12px] text-danger'}
            >
              {outcomeText}
            </p>
          )}
          <div>
            <Button type="submit" variant="primary" icon={<ImageUp size={15} aria-hidden />} disabled={!canUpload}>
              {busy ? t('ProxyArt.uploading') : t('ProxyArt.upload')}
            </Button>
          </div>
        </div>
        {picked && (
          <img
            src={picked.previewUrl}
            alt={t('ProxyArt.preview')}
            className="aspect-[745/1040] w-[180px] rounded-[4.75%/3.4%] border border-border-subtle object-cover"
          />
        )}
      </form>
      <section className="mx-pad mb-pad flex flex-col gap-2" aria-label={t('ProxyArt.listLabel')}>
        <p role="status" className="text-[12px] text-text-muted" data-testid="proxy-art-count">
          {listState === 'failed'
            ? t('ProxyArt.listFailed')
            : t('ProxyArt.count', { count: items.length, limit })}
        </p>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-1.5">
              {thumbnails[item.id]
                ? (
                  <img
                    src={thumbnails[item.id]}
                    alt={item.cardName}
                    className="aspect-[745/1040] w-full rounded-[4.75%/3.4%] border border-border-subtle object-cover"
                  />
                )
                : <div className="aspect-[745/1040] w-full rounded-[4.75%/3.4%] bg-bg-sunken" aria-hidden />}
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate text-[13px] text-text-primary" title={item.cardName}>{item.cardName}</span>
                <IconButton label={t('ProxyArt.delete', { name: item.cardName })} onClick={() => void remove(item.id)}>
                  <Trash2 size={14} aria-hidden />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

const NotSupported = () => {
  const { t } = useTranslation();
  return <p className="p-pad text-[13px] text-text-muted">{t('ProxyArt.unsupported')}</p>;
};

const ProxyArt = () => {
  const supported = useAppSelector(server.Selectors.getSupportsProxyArt);
  return (
    <Layout>
      <AuthGuard />
      {supported ? <ProxyArtContent /> : <NotSupported />}
    </Layout>
  );
};

export default ProxyArt;
