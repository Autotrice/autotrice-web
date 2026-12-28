import { z } from 'zod';
import type { TFunction } from 'i18next';
import type { HostDTO } from '@app/services';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Email is required to register (guests can still play without an account). `emailRequiredByServer` is set
 * after the server refuses a registration for want of an email, and only changes the message a blank email gets.
 * Servatrice does not advertise whether it requires an email, so the client always asks for one.
 */
export const buildRegisterFormSchema = (t: TFunction, emailRequiredByServer: boolean) => {
  const required = t('Common.validation.required');
  const minPasswordChars = t('Common.validation.minChars', { count: 8 });
  const invalidEmail = t('RegisterForm.validation.invalidEmail');

  const emailField = z.string().trim()
    .min(1, emailRequiredByServer ? t('RegisterForm.validation.emailRequired') : required)
    .regex(EMAIL_PATTERN, invalidEmail);

  return z
    .object({
      userName: z.string().trim().min(1, required),
      password: z.string().min(1, required).min(8, minPasswordChars),
      passwordConfirm: z.string().min(1, required),
      email: emailField,
      emailConfirm: z.string().trim().min(1, required),
      country: z.string().optional(),
      selectedHost: z.custom<HostDTO>((v) => v !== undefined && v !== null, {
        message: required,
      }),
    })
    .refine((data) => data.password === data.passwordConfirm, {
      path: ['passwordConfirm'],
      message: t('Common.validation.passwordsMustMatch'),
    })
    .refine((data) => data.email === data.emailConfirm, {
      path: ['emailConfirm'],
      message: t('Common.validation.emailsMustMatch'),
    });
};

export type RegisterFormValues = z.infer<ReturnType<typeof buildRegisterFormSchema>>;
