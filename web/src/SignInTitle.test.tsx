import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { BRAND } from '@brand';
import { SignInGate } from './components/SignInGate';

afterEach(cleanup);

it('the tab is named in the language the sign-in screen shows', () => {
  render(<SignInGate kind="signedOut" onContinue={() => {}} />);
  expect(document.title).toBe(BRAND.productNameAr);
  fireEvent.click(screen.getByRole('button', { name: 'English' }));
  expect(document.title).toBe(BRAND.productName);
});
