import { computeTwilioSignature, isValidTwilioSignature } from './twilio-signature';

// Twilio's documented example (https://www.twilio.com/docs/usage/security#validating-requests).
const URL = 'https://mycompany.com/myapp.php?foo=1&bar=2';
const PARAMS = {
  CallSid: 'CA1234567890ABCDE',
  Caller: '+14158675310',
  Digits: '1234',
  From: '+14158675310',
  To: '+18005551212',
};
const TOKEN = '12345';
const EXPECTED = 'GvWf1cFY/Q7PnoempGyD5oXAezc=';

describe('Twilio signature', () => {
  it("matches Twilio's documented example", () => {
    expect(computeTwilioSignature(TOKEN, URL, PARAMS)).toBe(EXPECTED);
  });

  it('does not depend on parameter order', () => {
    const shuffled = { To: PARAMS.To, Digits: PARAMS.Digits, CallSid: PARAMS.CallSid, From: PARAMS.From, Caller: PARAMS.Caller };
    expect(computeTwilioSignature(TOKEN, URL, shuffled)).toBe(EXPECTED);
  });

  it('accepts the correct signature', () => {
    expect(isValidTwilioSignature(TOKEN, URL, PARAMS, EXPECTED)).toBe(true);
  });

  it.each([
    ['a tampered param', TOKEN, URL, { ...PARAMS, Digits: '9999' }, EXPECTED],
    ['a different URL', TOKEN, 'https://mycompany.com/myapp.php', PARAMS, EXPECTED],
    ['a wrong token', 'wrong', URL, PARAMS, EXPECTED],
    ['a missing signature', TOKEN, URL, PARAMS, undefined],
    ['a signature of different length', TOKEN, URL, PARAMS, 'abc'],
    ['an empty token', '', URL, PARAMS, EXPECTED],
  ])('rejects %s', (_label, token, url, params, signature) => {
    expect(isValidTwilioSignature(token as string, url as string, params as Record<string, string>, signature as string | undefined)).toBe(false);
  });
});
