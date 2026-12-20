import { useCallback, useEffect, useMemo } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';

import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { CountryDropdown, InputField } from '@app/components';
import { KnownHosts } from '@app/feature-widgets/known-hosts';
import type { HostDTO } from '@app/services';
import { server } from '@autotrice/data';
import { useAppDispatch } from '@app/store';
import { useRegisterForm } from './useRegisterForm';
import {
  buildRegisterFormSchema,
  type RegisterFormValues,
} from './registerFormSchema';

import './RegisterForm.css';

export type { RegisterFormValues };

interface RegisterFormProps {
  onSubmit: (values: RegisterFormValues) => void;
}

const RegisterForm = ({ onSubmit }: RegisterFormProps) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const {
    emailRequired,
    emailError,
    passwordError,
    userNameError,
    error,
    submittedValues,
    onHostChange,
    onEmailChange,
    onPasswordChange,
    onUserNameChange,
  } = useRegisterForm();

  const schema = useMemo(() => buildRegisterFormSchema(t, emailRequired), [t, emailRequired]);

  const {
    control,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    getFieldState,
    getValues,
    watch,
  } = useForm<RegisterFormValues>({
    // After a rejection the session remount rebuilds this form; refill it with what was sent.
    defaultValues: submittedValues ?? {
      userName: '',
      password: '',
      passwordConfirm: '',
      email: '',
      emailConfirm: '',
      realName: '',
      country: '',
      selectedHost: undefined as unknown as HostDTO,
    },
    resolver: zodResolver(schema),
  });

  // A server error can arrive in a freshly mounted form (a rejection remounts
  // it), where nothing is touched yet and InputField would hide the message,
  // and where nothing has been submitted, so editing the field does not
  // re-validate it: show and clear server errors here instead.
  const syncServerError = useCallback((field: 'email' | 'userName' | 'password', message: string | null) => {
    if (message) {
      setValue(field, getValues(field) ?? '', { shouldTouch: true });
      setError(field, { type: 'server', message });
    } else if (getFieldState(field).error?.type === 'server') {
      clearErrors(field);
    }
  }, [setValue, getValues, setError, getFieldState, clearErrors]);
  useEffect(() => {
    syncServerError('email', emailError);
  }, [emailError, syncServerError]);
  useEffect(() => {
    syncServerError('userName', userNameError);
  }, [userNameError, syncServerError]);
  useEffect(() => {
    syncServerError('password', passwordError);
  }, [passwordError, syncServerError]);

  useEffect(() => {
    if (emailRequired) {
      setValue('email', getValues('email') ?? '', { shouldTouch: true, shouldValidate: true });
    }
  }, [emailRequired, setValue, getValues]);

  const formUserName = watch('userName');
  const formPassword = watch('password');
  const formEmail = watch('email');
  const formHost = watch('selectedHost');
  useEffect(() => {
    onUserNameChange(formUserName);
  }, [formUserName, onUserNameChange]);
  useEffect(() => {
    onPasswordChange(formPassword);
  }, [formPassword, onPasswordChange]);
  useEffect(() => {
    onEmailChange(formEmail);
  }, [formEmail, onEmailChange]);
  useEffect(() => {
    onHostChange(formHost);
  }, [formHost, onHostChange]);

  const submit = handleSubmit((values) => {
    dispatch(server.Actions.clearRegistrationErrors());
    onSubmit({
      ...values,
      userName: values.userName?.trim(),
      email: values.email?.trim(),
      realName: values.realName?.trim(),
    });
  });

  return (
    <>
      <form className="RegisterForm" onSubmit={submit}>
        <div className="RegisterForm-column">
          <div className="RegisterForm-item">
            <Controller
              name="userName"
              control={control}
              render={({ field, fieldState }) => (
                <InputField
                  {...field}
                  label={t('Common.label.username')}
                  autoComplete="username"
                  error={fieldState.error?.message}
                  touched={fieldState.isTouched}
                />
              )}
            />
          </div>
          <div className="RegisterForm-item">
            <Controller
              name="password"
              control={control}
              render={({ field, fieldState }) => (
                <InputField
                  {...field}
                  label={t('Common.label.password')}
                  type="password"
                  autoComplete='new-password'
                  error={fieldState.error?.message}
                  touched={fieldState.isTouched}
                />
              )}
            />
          </div>
          <div className="RegisterForm-item">
            <Controller
              name="passwordConfirm"
              control={control}
              render={({ field, fieldState }) => (
                <InputField
                  {...field}
                  label={t('Common.label.confirmPassword')}
                  type="password"
                  autoComplete='new-password'
                  error={fieldState.error?.message}
                  touched={fieldState.isTouched}
                />
              )}
            />
          </div>
          <div className="RegisterForm-item">
            <Controller
              name="selectedHost"
              control={control}
              render={({ field, fieldState }) => (
                <KnownHosts
                  value={field.value}
                  onChange={field.onChange}
                  error={fieldState.error?.message}
                  touched={fieldState.isTouched}
                />
              )}
            />
          </div>
        </div>
        <div className="RegisterForm-column">
          <div className="RegisterForm-item">
            <Controller
              name="realName"
              control={control}
              render={({ field, fieldState }) => (
                <InputField
                  {...field}
                  value={field.value ?? ''}
                  label={t('Common.label.realName')}
                  error={fieldState.error?.message}
                  touched={fieldState.isTouched}
                />
              )}
            />
          </div>
          <div className="RegisterForm-item">
            <Controller
              name="email"
              control={control}
              render={({ field, fieldState }) => (
                <InputField
                  {...field}
                  value={field.value ?? ''}
                  label={t('Common.label.email')}
                  type="email"
                  error={fieldState.error?.message}
                  touched={fieldState.isTouched}
                />
              )}
            />
          </div>
          <div className="RegisterForm-item">
            <Controller
              name="emailConfirm"
              control={control}
              render={({ field, fieldState }) => (
                <InputField
                  {...field}
                  value={field.value ?? ''}
                  label={t('Common.label.confirmEmail')}
                  type="email"
                  error={fieldState.error?.message}
                  touched={fieldState.isTouched}
                />
              )}
            />
          </div>
          <div className="RegisterForm-item">
            <Controller
              name="country"
              control={control}
              render={({ field }) => (
                <CountryDropdown
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  name={field.name}
                />
              )}
            />
          </div>
          <Button className="RegisterForm-submit tall" color="primary" variant="contained" type="submit">
            {t('RegisterForm.label.register')}
          </Button>
        </div>
      </form>

      {error && (
        <div className="RegisterForm-item">
          <Typography color="error">{error}</Typography>
        </div>
      )}
    </>
  );
};

export default RegisterForm;
