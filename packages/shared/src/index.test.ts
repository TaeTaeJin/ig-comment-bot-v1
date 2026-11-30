import assert from 'node:assert/strict';
import { describe, expect, test } from 'vitest';
import { autoDmFormSchema, describeActivity, instagramUsernameSchema, parseKeywordInput, toAutoDmSettings } from './index.ts';

test('선행 @는 30자 Instagram 아이디 길이에 포함하지 않는다', () => {
  const username = 'a'.repeat(30);

  assert.equal(instagramUsernameSchema.parse(`@${username}`), username);
  assert.equal(instagramUsernameSchema.safeParse(`@${username}a`).success, false);
});

describe('auto DM form', () => {
  test('keywords are split on commas/newlines, trimmed and de-duplicated', () => {
    expect(parseKeywordInput(' 예약, 신청 ,예약,\n,가격 ')).toEqual(['예약', '신청', '가격']);
    expect(parseKeywordInput('')).toEqual([]);
  });
  test('converts the form into API settings; empty confirmation falls back to null', () => {
    expect(toAutoDmSettings({ followUpText: '  양식  ', privateReplyText: '  ', keywords: '예약' }))
      .toEqual({ followUpText: '양식', privateReplyText: null, triggerKeywords: ['예약'] });
  });
  test('rejects empty or too long messages and too many keywords', () => {
    expect(autoDmFormSchema.safeParse({ followUpText: ' ', privateReplyText: '', keywords: '' }).success).toBe(false);
    expect(autoDmFormSchema.safeParse({ followUpText: 'x'.repeat(1001), privateReplyText: '', keywords: '' }).success).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => `k${i}`).join(',');
    expect(autoDmFormSchema.safeParse({ followUpText: 'x', privateReplyText: '', keywords: many }).success).toBe(false);
  });
});

describe('activity labels', () => {
  test('skips carry a readable reason; unknown values fall back safely', () => {
    expect(describeActivity({ type: 'FOLLOW_UP_SENT', skipReason: null })).toBe('DM 보냄');
    expect(describeActivity({ type: 'COMMENT_SKIPPED', skipReason: 'NO_KEYWORD_MATCH' })).toBe('건너뜀 · 키워드 불일치');
    expect(describeActivity({ type: 'COMMENT_SKIPPED', skipReason: 'CAMPAIGN_DISABLED' })).toBe('건너뜀 · 꺼져 있음');
    expect(describeActivity({ type: 'COMMENT_SKIPPED', skipReason: 'SOMETHING_NEW' as never })).toBe('건너뜀');
    expect(describeActivity({ type: 'COMMENT_SKIPPED', skipReason: null })).toBe('건너뜀');
    expect(describeActivity({ type: 'NEW_TYPE' as never, skipReason: null })).toBe('기록됨');
  });
});
