import { useEffect, useState } from 'react';

export interface PromptDialogHandle {
  value: string;
  error: string | null;
  handleChange: (v: string) => void;
  handleSubmit: (e?: React.FormEvent<HTMLFormElement>) => void;
}

export interface UsePromptDialogArgs {
  isOpen: boolean;
  initialValue: string;
  validate?: (value: string) => string | null;
  /** See PromptDialogProps.revalidateOn. */
  revalidateOn?: (onChange: () => void) => () => void;
  onSubmit: (value: string) => void;
}

export function usePromptDialog({
  isOpen,
  initialValue,
  validate,
  revalidateOn,
  onSubmit,
}: UsePromptDialogArgs): PromptDialogHandle {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setValue(initialValue);
      setError(null);
    }
  }, [isOpen, initialValue]);

  // An error can depend on more than the value (e.g. a budget that refills): re-check it when that changes.
  useEffect(() => {
    if (!isOpen || !revalidateOn || !validate || error == null) {
      return undefined;
    }
    return revalidateOn(() => setError(validate(value)));
  }, [isOpen, revalidateOn, validate, value, error]);

  const handleChange = (v: string) => {
    setValue(v);
    if (error) {
      setError(null);
    }
  };

  const handleSubmit = (e?: React.FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    if (validate) {
      const message = validate(value);
      if (message) {
        setError(message);
        return;
      }
    }
    onSubmit(value);
  };

  return { value, error, handleChange, handleSubmit };
}
