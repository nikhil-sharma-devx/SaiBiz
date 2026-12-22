import { translate, parseLang } from '../index';
import { HI } from '../hi';

describe('language', () => {
  it('shows English unchanged and Hindi where a translation exists', () => {
    expect(translate('en', 'Settings')).toBe('Settings');
    expect(translate('hi', 'Settings')).toBe(HI['Settings']);
    expect(translate('hi', 'Some text nobody translated')).toBe('Some text nobody translated');
  });
  it('has no empty translations', () => {
    for (const [k, v] of Object.entries(HI)) { expect(k.trim()).not.toBe(''); expect(v.trim()).not.toBe(''); }
  });
  it('falls back to English for an unknown saved value', () => {
    expect(parseLang('hi')).toBe('hi');
    expect(parseLang('fr')).toBe('en');
    expect(parseLang(undefined)).toBe('en');
  });
});
