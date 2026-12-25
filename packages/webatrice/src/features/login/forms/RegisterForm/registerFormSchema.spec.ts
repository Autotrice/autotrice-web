import { buildRegisterFormSchema, type RegisterFormValues } from './registerFormSchema';

// Identity-ish translator: returns the key (plus count for interpolation cases)
const t = ((key: string, opts?: Record<string, unknown>) =>
  opts && 'count' in opts ? `${key}:${opts.count}` : key) as any;

const host = { id: 1, name: 'h', host: 'h', port: '4747' } as any;

const baseValues = (overrides: Partial<RegisterFormValues> = {}): RegisterFormValues =>
  ({
    userName: 'alice',
    password: 'password1',
    passwordConfirm: 'password1',
    email: '',
    emailConfirm: '',
    country: '',
    selectedHost: host,
    ...overrides,
  }) as RegisterFormValues;

const valid = (overrides: Partial<RegisterFormValues> = {}) => baseValues({ email: 'a@b.com', emailConfirm: 'a@b.com', ...overrides });

describe('buildRegisterFormSchema', () => {
  const schema = buildRegisterFormSchema(t, false);

  test('accepts a valid payload', () => {
    expect(schema.safeParse(valid()).success).toBe(true);
  });

  test('rejects an empty userName', () => {
    const result = schema.safeParse(valid({ userName: '' }));
    expect(result.success).toBe(false);
  });

  test('rejects a password shorter than 8 chars', () => {
    const result = schema.safeParse(valid({ password: 'short', passwordConfirm: 'short' }));
    expect(result.success).toBe(false);
  });

  test('rejects mismatched password confirmation', () => {
    const result = schema.safeParse(valid({ passwordConfirm: 'different1' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('passwordConfirm'))).toBe(true);
    }
  });

  test('rejects a missing selectedHost', () => {
    const result = schema.safeParse(valid({ selectedHost: undefined as any }));
    expect(result.success).toBe(false);
  });

  test('requires an email, with the generic required message', () => {
    const result = schema.safeParse(baseValues({ email: '', emailConfirm: '' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.find((i) => i.path.includes('email'))?.message).toBe('Common.validation.required');
    }
  });

  test('treats a whitespace-only email as blank', () => {
    expect(schema.safeParse(baseValues({ email: '  ', emailConfirm: ' ' })).success).toBe(false);
  });

  test('rejects a malformed email', () => {
    const result = schema.safeParse(valid({ email: 'not-an-email', emailConfirm: 'not-an-email' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('email'))).toBe(true);
    }
  });

  test('rejects an email with a blank confirmation', () => {
    const result = schema.safeParse(valid({ emailConfirm: '' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('emailConfirm'))).toBe(true);
    }
  });

  test('rejects mismatched email confirmation', () => {
    const result = schema.safeParse(valid({ emailConfirm: 'c@d.com' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('emailConfirm'))).toBe(true);
    }
  });
});

describe('buildRegisterFormSchema — after the server refused for want of an email', () => {
  const schema = buildRegisterFormSchema(t, true);

  test('rejects an empty email when required, naming the server requirement', () => {
    const result = schema.safeParse(baseValues({ email: '', emailConfirm: '' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.includes('email'));
      expect(issue?.message).toBe('RegisterForm.validation.emailRequired');
    }
  });

  test('rejects a malformed email when required', () => {
    const result = schema.safeParse(baseValues({ email: 'bad', emailConfirm: 'bad' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('email'))).toBe(true);
    }
  });

  test('rejects mismatched email confirmation', () => {
    const result = schema.safeParse(
      baseValues({ email: 'a@b.com', emailConfirm: 'c@d.com' }),
    );
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('emailConfirm'))).toBe(true);
    }
  });

  test('accepts matching emails', () => {
    expect(
      schema.safeParse(baseValues({ email: 'a@b.com', emailConfirm: 'a@b.com' })).success,
    ).toBe(true);
  });
});
