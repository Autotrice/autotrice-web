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

describe('buildRegisterFormSchema — email not required', () => {
  const schema = buildRegisterFormSchema(t, false);

  test('accepts a valid payload', () => {
    expect(schema.safeParse(baseValues()).success).toBe(true);
  });

  test('rejects an empty userName', () => {
    const result = schema.safeParse(baseValues({ userName: '' }));
    expect(result.success).toBe(false);
  });

  test('rejects a password shorter than 8 chars', () => {
    const result = schema.safeParse(baseValues({ password: 'short', passwordConfirm: 'short' }));
    expect(result.success).toBe(false);
  });

  test('rejects mismatched password confirmation', () => {
    const result = schema.safeParse(baseValues({ passwordConfirm: 'different1' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('passwordConfirm'))).toBe(true);
    }
  });

  test('rejects a missing selectedHost', () => {
    const result = schema.safeParse(baseValues({ selectedHost: undefined as any }));
    expect(result.success).toBe(false);
  });

  test('allows empty email when email is not required', () => {
    expect(schema.safeParse(baseValues({ email: '', emailConfirm: '' })).success).toBe(true);
  });

  test('rejects a malformed email even before the server marks email as required', () => {
    const result = schema.safeParse(baseValues({ email: 'not-an-email', emailConfirm: 'not-an-email' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('email'))).toBe(true);
    }
  });

  test('accepts omitted email fields', () => {
    const { email: _e, emailConfirm: _c, ...rest } = baseValues();
    expect(schema.safeParse(rest).success).toBe(true);
  });

  test('accepts whitespace-only email fields as blank', () => {
    expect(schema.safeParse(baseValues({ email: '  ', emailConfirm: ' ' })).success).toBe(true);
  });

  test('rejects an email with a blank confirmation', () => {
    const result = schema.safeParse(baseValues({ email: 'a@b.com', emailConfirm: '' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('emailConfirm'))).toBe(true);
    }
  });

  test('rejects a confirmation with a blank email', () => {
    const result = schema.safeParse(baseValues({ email: '', emailConfirm: 'a@b.com' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('emailConfirm'))).toBe(true);
    }
  });

  test('accepts matching valid emails', () => {
    expect(schema.safeParse(baseValues({ email: 'a@b.com', emailConfirm: 'a@b.com' })).success).toBe(true);
  });

  test('rejects mismatched email confirmation when an email is entered', () => {
    const result = schema.safeParse(baseValues({ email: 'a@b.com', emailConfirm: 'c@d.com' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('emailConfirm'))).toBe(true);
    }
  });
});

describe('buildRegisterFormSchema — email required', () => {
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
