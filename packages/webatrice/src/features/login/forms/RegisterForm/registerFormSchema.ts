import { z } from 'zod';
import type { TFunction } from 'i18next';
import type { HostDTO } from '@app/services';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Email is optional by default: blank email and confirmation are valid. Once either is filled,
 * both must match and be a valid email. `emailRequired` is set after the server refuses a
 * registration for want of an email.
 */
export const buildRegisterFormSchema = (t: TFunction, emailRequired: boolean) => {
  const required = t('Common.validation.required');
  const minPasswordChars = t('Common.validation.minChars', { count: 8 });
  const invalidEmail = t('RegisterForm.validation.invalidEmail');
  const emailRequiredByServer = t('RegisterForm.validation.emailRequired');

  const emailField = emailRequired
    ? z.string().trim().min(1, emailRequiredByServer).regex(EMAIL_PATTERN, invalidEmail)
    : z.string().trim().refine((v) => v === '' || EMAIL_PATTERN.test(v), invalidEmail).optional();

  return z
    .object({
      userName: z.string().trim().min(1, required),
      password: z.string().min(1, required).min(8, minPasswordChars),
      passwordConfirm: z.string().min(1, required),
      email: emailField,
      emailConfirm: emailRequired
        ? z.string().trim().min(1, required)
        : z.string().trim().optional(),
      country: z.string().optional(),
      selectedHost: z.custom<HostDTO>((v) => v !== undefined && v !== null, {
        message: required,
      }),
    })
    .refine((data) => data.password === data.passwordConfirm, {
      path: ['passwordConfirm'],
      message: t('Common.validation.passwordsMustMatch'),
    })
    .refine((data) => {
      const email = data.email ?? '';
      const confirm = data.emailConfirm ?? '';
      if (!emailRequired && !email && !confirm) {
        return true;
      }
      return email === confirm;
    }, {
      path: ['emailConfirm'],
      message: t('Common.validation.emailsMustMatch'),
    });
};

export type RegisterFormValues = z.infer<ReturnType<typeof buildRegisterFormSchema>>;
