import { describe, expect, it } from 'vitest';
import {
  buildPostShareUrl,
  buildShareUrl,
  parseShareRoute,
  resolvePostShareKind,
} from '../src/utils/shareLinks';
import { getUploadCompressionSettings } from '../src/utils/preferences';

describe('shareLinks', () => {
  it('builds clean URLs for all 6 link types using provided/active origin', () => {
    expect(buildShareUrl('post', 'abc123', 'https://syphra.com')).toBe('https://syphra.com/post/abc123');
    expect(buildShareUrl('reel', 'r1', 'https://syphra.com')).toBe('https://syphra.com/reel/r1');
    expect(buildShareUrl('video', 'v1', 'https://syphra.com')).toBe('https://syphra.com/video/v1');
    expect(buildShareUrl('photo', 'p1', 'https://syphra.com')).toBe('https://syphra.com/photo/p1');
    expect(buildShareUrl('profile', '@shihab', 'https://syphra.com')).toBe('https://syphra.com/shihab');
    expect(buildShareUrl('group', 'grp_42', 'https://syphra.com')).toBe('https://syphra.com/group/grp_42');
  });

  it('automatically adapts to staging or custom domains', () => {
    expect(buildShareUrl('profile', 'nexa', 'https://srsyphra.netlify.app')).toBe('https://srsyphra.netlify.app/nexa');
    expect(buildPostShareUrl({ id: 'p99', authorUid: 'u1', isReel: true }, undefined, undefined, 'https://syphra.com')).toBe(
      'https://syphra.com/reel/p99',
    );
  });

  it('resolves post kinds accurately', () => {
    expect(resolvePostShareKind({ isReel: true })).toBe('reel');
    expect(resolvePostShareKind({ postType: 'video' })).toBe('video');
    expect(resolvePostShareKind({ postType: 'photo' })).toBe('photo');
    expect(resolvePostShareKind({ postType: 'text' })).toBe('post');
  });

  it('parses all clean paths, __route handoff, and legacy query links', () => {
    expect(parseShareRoute('/post/u1_p1')).toEqual({
      kind: 'post',
      id: 'u1_p1',
      authorUid: 'u1',
      postId: 'p1',
    });
    expect(parseShareRoute('/reel/r77')).toEqual({
      kind: 'reel',
      id: 'r77',
      authorUid: undefined,
      postId: 'r77',
    });
    expect(parseShareRoute('/video/u2_v9')).toEqual({
      kind: 'video',
      id: 'u2_v9',
      authorUid: 'u2',
      postId: 'v9',
    });
    expect(parseShareRoute('/photo/u3_ph4')).toEqual({
      kind: 'photo',
      id: 'u3_ph4',
      authorUid: 'u3',
      postId: 'ph4',
    });
    expect(parseShareRoute('/SyphraUser')).toEqual({
      kind: 'profile',
      id: 'SyphraUser',
      username: 'SyphraUser',
    });
    expect(parseShareRoute('/@SyphraUser')).toEqual({
      kind: 'profile',
      id: 'SyphraUser',
      username: 'SyphraUser',
    });
    expect(parseShareRoute('/settings')).toBeNull();
    expect(parseShareRoute('/privacy')).toBeNull();
    expect(parseShareRoute('/about')).toBeNull();
    expect(parseShareRoute('/sw.js')).toBeNull();
    expect(parseShareRoute('/group/grp1')).toEqual({
      kind: 'group',
      id: 'grp1',
    });
    expect(parseShareRoute('/', '?__route=%2Fcreator')).toEqual({
      kind: 'profile',
      id: 'creator',
      username: 'creator',
    });
    expect(parseShareRoute('/', '?__route=%2F%40creator')).toEqual({
      kind: 'profile',
      id: 'creator',
      username: 'creator',
    });
    expect(parseShareRoute('/', '?post=u9_p8')).toEqual({
      kind: 'post',
      id: 'u9_p8',
      authorUid: 'u9',
      postId: 'p8',
    });
    expect(parseShareRoute('/', '?story=u9_s1')).toEqual({
      kind: 'story',
      id: 'u9_s1',
      authorUid: 'u9',
      storyId: 's1',
    });
  });

  it('returns valid compression presets', () => {
    const preset = getUploadCompressionSettings();
    expect(preset.maxWidth).toBeGreaterThanOrEqual(720);
    expect(preset.quality).toBeGreaterThan(0.5);
    expect(preset.quality).toBeLessThanOrEqual(1);
  });
});
