import { act, fireEvent, screen } from '@testing-library/react';

import { renderWithProviders, disconnectedState } from '../../../../__test-utils__';
import { useRequestPasswordResetForm } from './useRequestPasswordResetForm';
import { server } from '@autotrice/data';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';

const Probe = () => {
  const { error, setError, isMFA, setIsMFA } = useRequestPasswordResetForm();
  return (
    <div>
      <span data-testid="error">{String(error)}</span>
      <span data-testid="isMFA">{String(isMFA)}</span>
      <button data-testid="clearError" onClick={() => setError(null)} />
      <button data-testid="setMFA" onClick={() => setIsMFA(true)} />
    </div>
  );
};

describe('useRequestPasswordResetForm', () => {
  test('starts with error null and isMFA false', () => {
    renderWithProviders(<Probe />, { preloadedState: disconnectedState });
    expect(screen.getByTestId('error').textContent).toBe('null');
    expect(screen.getByTestId('isMFA').textContent).toBe('false');
  });

  test('RESET_PASSWORD_FAILED sets the generic error', () => {
    const { store } = renderWithProviders(<Probe />, { preloadedState: disconnectedState });
    act(() => {
      store.dispatch({ type: server.Types.RESET_PASSWORD_FAILED, payload: {} });
    });
    expect(screen.getByTestId('error').textContent).toBe('failed');
  });

  test('RESET_PASSWORD_FAILED with RespAccountHasNoEmail says the account has no email', () => {
    const { store } = renderWithProviders(<Probe />, { preloadedState: disconnectedState });
    act(() => {
      store.dispatch({
        type: server.Types.RESET_PASSWORD_FAILED,
        payload: { responseCode: Response_ResponseCode.RespAccountHasNoEmail },
      });
    });
    expect(screen.getByTestId('error').textContent).toBe('noEmail');
  });

  test('RESET_PASSWORD_CHALLENGE sets isMFA true', () => {
    const { store } = renderWithProviders(<Probe />, { preloadedState: disconnectedState });
    act(() => {
      store.dispatch({ type: server.Types.RESET_PASSWORD_CHALLENGE, payload: {} });
    });
    expect(screen.getByTestId('isMFA').textContent).toBe('true');
  });

  test('exposes setters that update state', () => {
    const { store } = renderWithProviders(<Probe />, { preloadedState: disconnectedState });
    act(() => {
      store.dispatch({ type: server.Types.RESET_PASSWORD_FAILED, payload: {} });
    });
    expect(screen.getByTestId('error').textContent).toBe('failed');

    fireEvent.click(screen.getByTestId('clearError'));
    expect(screen.getByTestId('error').textContent).toBe('null');

    fireEvent.click(screen.getByTestId('setMFA'));
    expect(screen.getByTestId('isMFA').textContent).toBe('true');
  });
});
