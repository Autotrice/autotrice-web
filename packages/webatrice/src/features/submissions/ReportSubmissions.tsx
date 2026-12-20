import { server } from '@autotrice/data';
import { Layout } from '@app/feature-wrappers/layout';
import { useAppSelector } from '@app/store';

import SubmissionsPage from './SubmissionsPage';

const ReportSubmissions = () => {
  const isConnected = useAppSelector(server.Selectors.getIsConnected);
  return (
    <Layout showNav={isConnected}>
      <SubmissionsPage page="reports" kinds={['issue', 'gap']} columns="report" />
    </Layout>
  );
};

export default ReportSubmissions;
