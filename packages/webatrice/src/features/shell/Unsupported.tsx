import { useTranslation } from 'react-i18next';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';

import { Layout } from '@app/feature-wrappers/layout';
import { getBrowserSupport } from '@app/utils';

import './Unsupported.css';

// Ids come from public/preflight.js, which can be newer than this bundle: an
// unknown id falls back to the raw id so the screen never crashes.
const FEATURE_LABEL_KEYS: Record<string, string> = {
  syntax: 'Unsupported.feature.syntax',
  esModules: 'Unsupported.feature.esModules',
  bigInt: 'Unsupported.feature.bigInt',
  webSocket: 'Unsupported.feature.webSocket',
  cryptoRandom: 'Unsupported.feature.cryptoRandom',
  textEncoder: 'Unsupported.feature.textEncoder',
  structuredClone: 'Unsupported.feature.structuredClone',
  fetch: 'Unsupported.feature.fetch',
  indexedDB: 'Unsupported.feature.indexedDB',
  resizeObserver: 'Unsupported.feature.resizeObserver',
  webCrypto: 'Unsupported.feature.webCrypto',
  worker: 'Unsupported.feature.worker',
  broadcastChannel: 'Unsupported.feature.broadcastChannel',
  clipboard: 'Unsupported.feature.clipboard',
};

const Unsupported = () => {
  const { t } = useTranslation();
  const { missingRequired, missingOptional } = getBrowserSupport();

  const featureLabel = (feature: string) => {
    const labelKey = FEATURE_LABEL_KEYS[feature];
    return labelKey ? t(labelKey) : feature;
  };

  return (
    <Layout className='Unsupported'>
      <Paper className='Unsupported-paper'>
        <div className='Unsupported-paper__header'>
          <Typography variant="h1">{ t('Unsupported.title') }</Typography>
          <Typography variant="subtitle1">{ t('Unsupported.subtitle1') }</Typography>
        </div>

        { missingRequired.length > 0 && (
          <div className='Unsupported-paper__missing'>
            <Typography variant="subtitle2" component="p">{ t('Unsupported.missing') }</Typography>
            <ul>
              { missingRequired.map((feature) => <li key={ feature }>{ featureLabel(feature) }</li>) }
            </ul>
          </div>
        ) }

        { missingOptional.length > 0 && (
          <Typography variant="subtitle2" component="p" className='Unsupported-paper__optional'>
            { t('Unsupported.optional', { features: missingOptional.map((feature) => featureLabel(feature)).join('; ') }) }
          </Typography>
        ) }

        <Typography variant="subtitle2" component="p" className='Unsupported-paper__note'>
          { t('Unsupported.subtitle2') }
        </Typography>

        <Button className='Unsupported-paper__reload' variant="contained" onClick={ () => window.location.reload() }>
          { t('Unsupported.reload') }
        </Button>
      </Paper>
    </Layout>
  );
};

export default Unsupported;
