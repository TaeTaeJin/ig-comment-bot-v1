// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@emotion/react';
import type { QueryClient } from '@tanstack/react-query';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { ActivityEvent, AutoDm, InstagramPost, SessionResponse } from '@ig/shared';
import { App } from '../src/app';
import { theme } from '../src/styles/theme';
import { createSessionClient } from '../src/api/session';

const user: SessionResponse = { user: { id: 'user-1', email: null, status: 'ACTIVE', createdAt: '2026-01-01T00:00:00Z' } };
const DEFAULT_REPLY = '팔로워인지 확인할게요!';
const autoDm = (over: Partial<AutoDm> = {}): AutoDm => ({
  id: 'c1', mediaId: 'm1', permalink: 'https://www.instagram.com/p/m1/', caption: '9월 사전예약 오픈', thumbnailUrl: null,
  followUpText: '양식 A', privateReplyText: null, triggerKeywords: [], enabled: true,
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...over,
});
const post = (id: string, over: Partial<InstagramPost> = {}): InstagramPost => ({
  id, permalink: `https://www.instagram.com/p/${id}/`, caption: `게시글 ${id}`, mediaType: 'IMAGE', thumbnailUrl: null, timestamp: null, autoDm: null, ...over,
});

let client: QueryClient;
let autoDms: AutoDm[];
let posts: InstagramPost[];
let eventPages: Record<string, { events: ActivityEvent[]; nextCursor: string | null }>;
let requests: { path: string; method: string; body: unknown }[];
let failing: { path: string; status: number; message: string } | null;

function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}
function mount(path: string) {
  render(<QueryClientProvider client={client}><ThemeProvider theme={theme}><MemoryRouter initialEntries={[path]}>
    <App /><Location />
  </MemoryRouter></ThemeProvider></QueryClientProvider>);
}

beforeEach(() => {
  localStorage.clear();
  autoDms = [];
  posts = [post('m1'), post('m2')];
  eventPages = { '/api/events': { events: [], nextCursor: null } };
  requests = [];
  failing = null;
  client = createSessionClient(localStorage, () => undefined);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path, method, body });
    if (failing && failing.path === path) return Response.json({ message: failing.message }, { status: failing.status });
    if (path === '/api/auth/me') return Response.json(user);
    if (path === '/api/automations' && method === 'GET') return Response.json({ autoDms, defaultPrivateReplyText: DEFAULT_REPLY });
    if (path === '/api/posts') return Response.json({ posts });
    if (path === '/api/account') return Response.json({ account: { username: 'my_shop', connectedSince: '2026-10-01T00:00:00Z' } });
    if (eventPages[path]) return Response.json(eventPages[path]);
    if (path === '/api/automations' && method === 'POST') {
      const created = autoDm({ id: `c${autoDms.length + 1}`, mediaId: body.mediaId, caption: `게시글 ${body.mediaId}`, ...body });
      autoDms = [created, ...autoDms];
      return Response.json({ autoDm: created }, { status: 201 });
    }
    const patch = /^\/api\/automations\/(.+)$/.exec(path);
    if (patch && method === 'PATCH') {
      autoDms = autoDms.map(item => (item.id === patch[1] ? { ...item, ...body } : item));
      return Response.json({ autoDm: autoDms.find(item => item.id === patch[1]) });
    }
    return Response.json({}, { status: 404 });
  });
});
afterEach(async () => {
  cleanup();
  await client.cancelQueries();
  client.clear();
  vi.restoreAllMocks();
});

describe('dashboard list', () => {
  test('shows each post with its own message and toggles it off', async () => {
    autoDms = [autoDm(), autoDm({ id: 'c2', mediaId: 'm2', caption: '10월 이벤트', followUpText: '양식 B' })];
    mount('/dashboard');
    const list = await screen.findByRole('list', { name: '자동 DM 목록' });
    expect(within(list).getByText('양식 A')).toBeInTheDocument();
    expect(within(list).getByText('양식 B')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: '9월 사전예약 오픈 자동 DM' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.setup().click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: '9월 사전예약 오픈 자동 DM' })).toHaveAttribute('aria-checked', 'false'));
    expect(requests).toContainEqual({ path: '/api/automations/c1', method: 'PATCH', body: { enabled: false } });
    expect(screen.getByText('꺼져 있어요')).toBeInTheDocument();
  });

  test('list failure offers a retry', { timeout: 15000 }, async () => {
    failing = { path: '/api/automations', status: 503, message: 'down' };
    mount('/dashboard');
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('자동 DM 목록을 불러오지 못했어요');
    failing = null;
    await userEvent.setup().click(screen.getByRole('button', { name: '다시 불러오기' }));
    await screen.findByRole('heading', { name: '첫 자동 DM을 만들어보세요' });
  });
});

describe('adding an auto DM', () => {
  test('pick a post, write the message, save, and see it on the dashboard', async () => {
    const actor = userEvent.setup();
    mount('/dashboard');
    await actor.click(await screen.findByRole('button', { name: '자동 DM 추가' }));
    await actor.click(await screen.findByRole('button', { name: '게시글 m2' }));
    expect(screen.getByLabelText('첫 메시지')).toHaveAttribute('placeholder', DEFAULT_REPLY);
    await actor.click(screen.getByRole('button', { name: '자동 DM 켜기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('보낼 DM을 입력해주세요');
    expect(requests.some(r => r.method === 'POST')).toBe(false);

    await actor.type(screen.getByLabelText('보낼 DM'), '  B 양식입니다  ');
    await actor.click(screen.getByText('고급 설정'));
    await actor.type(screen.getByLabelText('이 단어가 들어간 댓글에만 보내기'), '예약, 신청,예약');
    await actor.click(screen.getByRole('button', { name: '자동 DM 켜기' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'));
    expect(requests).toContainEqual({ path: '/api/automations', method: 'POST', body: { mediaId: 'm2', followUpText: 'B 양식입니다', privateReplyText: null, triggerKeywords: ['예약', '신청'] } });
    expect(await screen.findByText('B 양식입니다')).toBeInTheDocument();
  });

  test('server errors are shown in words and the form stays', async () => {
    const actor = userEvent.setup();
    mount('/automations/new');
    await actor.click(await screen.findByRole('button', { name: '게시글 m1' }));
    failing = { path: '/api/automations', status: 409, message: '이 게시글에는 이미 자동 DM이 있어요' };
    await actor.type(screen.getByLabelText('보낼 DM'), '양식');
    await actor.click(screen.getByRole('button', { name: '자동 DM 켜기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('이 게시글에는 이미 자동 DM이 있어요');
    expect(screen.getByTestId('location')).toHaveTextContent('/automations/new');
  });

  test('a post that already has an auto DM opens the edit screen', async () => {
    autoDms = [autoDm()];
    posts = [post('m1', { autoDm: { id: 'c1', enabled: true } })];
    const actor = userEvent.setup();
    mount('/automations/new');
    await actor.click(await screen.findByRole('button', { name: '게시글 m1 · 자동 DM 있음' }));
    await screen.findByRole('heading', { name: '자동 DM 수정' });
    expect(screen.getByLabelText('보낼 DM')).toHaveValue('양식 A');
  });

  test('Instagram failure is explained and can be retried', { timeout: 15000 }, async () => {
    failing = { path: '/api/posts', status: 502, message: 'Instagram 게시글을 불러오지 못했어요.' };
    mount('/automations/new');
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Instagram 게시글을 불러오지 못했어요.');
    failing = null;
    await userEvent.setup().click(screen.getByRole('button', { name: '다시 불러오기' }));
    await screen.findByRole('button', { name: '게시글 m1' });
  });
});

test('editing keeps the other settings and saves the new message', async () => {
  autoDms = [autoDm({ triggerKeywords: ['예약'], privateReplyText: '답장 주세요' })];
  const actor = userEvent.setup();
  mount('/automations/c1');
  const message = await screen.findByLabelText('보낼 DM');
  expect(screen.getByLabelText('이 단어가 들어간 댓글에만 보내기')).toHaveValue('예약');
  await actor.clear(message);
  await actor.type(message, '새 양식');
  await actor.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'));
  expect(requests).toContainEqual({ path: '/api/automations/c1', method: 'PATCH', body: { followUpText: '새 양식', privateReplyText: '답장 주세요', triggerKeywords: ['예약'] } });
});

test('an unknown auto DM id shows a way back', async () => {
  mount('/automations/nope');
  await screen.findByText('자동 DM을 찾을 수 없어요.');
  await userEvent.setup().click(screen.getByRole('button', { name: '목록으로' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'));
});


describe('dashboard header and recent activity', () => {
  const event = (id: string, over: Partial<ActivityEvent> = {}): ActivityEvent => ({
    id, type: 'FOLLOW_UP_SENT', skipReason: null, username: `fan_${id}`, createdAt: '2026-11-01T05:22:00Z',
    post: { caption: '9월 사전예약 오픈', permalink: 'https://www.instagram.com/p/m1/' }, ...over,
  });

  test('shows the connected account and readable activity rows with skip reasons', async () => {
    eventPages['/api/events'] = { events: [
      event('a'),
      event('b', { type: 'COMMENT_SKIPPED', skipReason: 'NO_KEYWORD_MATCH' }),
      event('c', { type: 'COMMENT_SKIPPED', skipReason: 'CAMPAIGN_DISABLED', post: null }),
    ], nextCursor: null };
    mount('/dashboard');
    await screen.findByText('@my_shop 연결됨');
    const rows = await screen.findByRole('list', { name: '최근 활동 목록' });
    const items = within(rows).getAllByRole('listitem').map(li => li.textContent);
    expect(items[0]).toContain('@fan_a DM 보냄');
    expect(items[0]).toContain('9월 사전예약 오픈');
    expect(items[1]).toContain('건너뜀 · 키워드 불일치');
    expect(items[2]).toContain('건너뜀 · 꺼져 있음');
    expect(screen.queryByRole('button', { name: '더 보기' })).not.toBeInTheDocument();
  });

  test('loads older activity with the server cursor', async () => {
    eventPages['/api/events'] = { events: [event('new')], nextCursor: '1700000000000.e1' };
    eventPages['/api/events?cursor=1700000000000.e1'] = { events: [event('old')], nextCursor: null };
    mount('/dashboard');
    await screen.findByText('@fan_new');
    await userEvent.setup().click(screen.getByRole('button', { name: '더 보기' }));
    await screen.findByText('@fan_old');
    await waitFor(() => expect(screen.queryByRole('button', { name: '더 보기' })).not.toBeInTheDocument());
  });

  test('empty activity explains when rows will appear', async () => {
    mount('/dashboard');
    await screen.findByText(/아직 활동이 없어요/);
  });
});

test('the old /posts/select link lands on the new post picker', async () => {
  mount('/posts/select');
  await screen.findByRole('button', { name: '게시글 m1' });
  expect(screen.getByTestId('location')).toHaveTextContent('/automations/new');
});
