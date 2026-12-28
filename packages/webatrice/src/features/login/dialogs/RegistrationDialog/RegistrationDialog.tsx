import { useTranslation } from 'react-i18next';

import { DialogShell } from '@app/dialogs';

import RegisterForm, { RegisterFormValues } from '../../forms/RegisterForm/RegisterForm';

interface RegistrationDialogProps {
  isOpen: boolean;
  handleClose?: () => void;
  onSubmit: (values: RegisterFormValues) => void;
}

const RegistrationDialog = ({ handleClose, isOpen, onSubmit }: RegistrationDialogProps) => {
  const { t } = useTranslation();

  return (
    <DialogShell
      className="RegistrationDialog"
      isOpen={isOpen}
      handleClose={handleClose}
      title={t('RegistrationDialog.title')}
      // The two-column form fills the 768px panel; it used to sit in a fixed 700px box (#629).
      size="xl"
    >
      <RegisterForm onSubmit={onSubmit} />
    </DialogShell>
  );
};

export default RegistrationDialog;
