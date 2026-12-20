import { server } from '@autotrice/data';
import { Layout } from '@app/feature-wrappers/layout';
import { useAppSelector } from '@app/store';

import SubmissionsPage from './SubmissionsPage';

const DeckSubmissions = () => {
  const isConnected = useAppSelector(server.Selectors.getIsConnected);
  return (
    <Layout showNav={isConnected}>
      <SubmissionsPage page="decks" kinds={['deck']} columns="deck" />
    </Layout>
  );
};

export default DeckSubmissions;
