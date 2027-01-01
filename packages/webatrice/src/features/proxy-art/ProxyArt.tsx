import { useCallback, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Trash2 } from 'lucide-react';

import { server } from '@autotrice/data';
import { PROXY_ART_HEIGHT, PROXY_ART_WIDTH } from '@autotrice/sockatrice';
import { AuthGuard, IconButton, PageTitle } from '@app/components';
import { Layout } from '@app/feature-wrappers/layout';
import { dragHasFiles, fromDataTransfer, type SourceFile } from '@app/services';
import { useAppSelector } from '@app/store';

import { ProxyArtBatch } from './ProxyArtBatch';
import { ProxyArtHelp } from './ProxyArtHelp';
import { useProxyArt } from './useProxyArt';
import { useProxyArtBatch } from './useProxyArtBatch';

export const ProxyArtContent = () => {
  const { t } = useTranslation();
  const { items, limit, listState, thumbnails, refresh, upload, remove } = useProxyArt();
  const batch = useProxyArtBatch({ refresh, upload });
  const { add } = batch;
  const [dragging, setDragging] = useState(false);
  const [dropFailed, setDropFailed] = useState(false);

  const onAdd = useCallback((sources: SourceFile[]) => {
    setDropFailed(false);
    add(sources);
  }, [add]);

  const onDrop = async (event: DragEvent<HTMLDivElement>) => {
    if (!dragHasFiles(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    setDragging(false);
    try {
      onAdd(await fromDataTransfer(event.dataTransfer));
    } catch {
      setDropFailed(true);
    }
  };

  return (
    // The whole page takes a drop: a near miss would otherwise make the browser open the image and lose the list.
    <div
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-bg-base"
      data-testid="proxy-art"
      onDragOver={(event) => {
        if (dragHasFiles(event.dataTransfer)) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(event) => void onDrop(event)}
    >
      <PageTitle
        title={t('ProxyArt.title')}
        subtitle={t('ProxyArt.subtitle', { width: PROXY_ART_WIDTH, height: PROXY_ART_HEIGHT })}
        actions={(
          <IconButton label={t('ProxyArt.refresh')} onClick={() => void refresh()} disabled={listState === 'loading'}>
            <RefreshCw size={15} aria-hidden />
          </IconButton>
        )}
      />
      <ProxyArtHelp startOpen={listState === 'ready' && items.length === 0} />
      <ProxyArtBatch
        batch={batch}
        items={items}
        limit={limit}
        listReady={listState === 'ready'}
        dragging={dragging}
        dropFailed={dropFailed}
        onAdd={onAdd}
      />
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
