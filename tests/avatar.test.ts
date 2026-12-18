import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, getProfile, setAvatar } from '@/lib/db/repo/profiles';
import { AVATAR_COLORS, AVATAR_SYMBOLS, isAvatarSymbol } from '@/lib/constants';

describe('profile pictures are built-in drawings', () => {
  it('a new profile gets a drawing and a color without being asked', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Alex', password: '' });
    const b = await createProfile(db, { name: 'Sam', password: '' });
    expect(isAvatarSymbol(a.symbol)).toBe(true);
    expect(a.symbol).not.toBe(b.symbol);
    expect(AVATAR_COLORS).toContain(a.avatar);
  });
  it('keeps a chosen drawing, and ignores one that is not on the list', async () => {
    const db = openDb(':memory:');
    expect((await createProfile(db, { name: 'Alex', password: '', symbol: 'rocket' })).symbol).toBe('rocket');
    expect(isAvatarSymbol((await createProfile(db, { name: 'Sam', password: '', symbol: '<script>' })).symbol)).toBe(true);
  });
  it('changing the picture saves the drawing and color', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Alex', password: '' });
    await setAvatar(db, a.id, { symbol: 'gamepad', color: '#7FE0C3' });
    expect(await getProfile(db, a.id)).toMatchObject({ symbol: 'gamepad', avatar: '#7FE0C3' });
  });
  it('refuses a drawing or color that is not allowed', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Alex', password: '' });
    await expect(setAvatar(db, a.id, { symbol: 'http://evil/x.png', color: '#7FE0C3' })).rejects.toThrow(/pictures/);
    await expect(setAvatar(db, a.id, { symbol: 'bird', color: 'url(javascript:1)' })).rejects.toThrow(/colors/);
  });
  it('offers 16 drawings', () => { expect(AVATAR_SYMBOLS).toHaveLength(16); });
});
