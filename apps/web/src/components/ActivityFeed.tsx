import styled from '@emotion/styled';
import { describeActivity, type ActivityEvent } from '@ig/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { eventsOptions } from '../api/dashboard';
import { caption } from './AutoDmEditor';
import { Card, ErrorText, SecondaryButton } from './ui';

const Section = styled(Card)`
  margin-top: 24px;
  padding: 22px 20px;
  h2 { margin: 0 0 4px; font-size: 18px; }
  > p { margin: 0; color: ${({ theme }) => theme.colors.muted}; font-size: 14px; }
`;
const Rows = styled.ol`
  list-style: none;
  margin: 14px 0 0;
  padding: 0;
  li { display: grid; grid-template-columns: 74px 1fr; gap: 10px; padding: 11px 0; border-top: 1px solid ${({ theme }) => theme.colors.line}; font-size: 14px; }
  time { color: ${({ theme }) => theme.colors.muted}; font-variant-numeric: tabular-nums; }
  strong { font-weight: 700; }
  span { display: block; margin-top: 2px; color: ${({ theme }) => theme.colors.muted}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

function when(iso: string, now = new Date()) {
  const at = new Date(iso);
  const time = at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  return at.toDateString() === now.toDateString() ? time : `${at.getMonth() + 1}/${at.getDate()} ${time}`;
}

function Row({ event }: { event: ActivityEvent }) {
  return (
    <li>
      <time dateTime={event.createdAt}>{when(event.createdAt)}</time>
      <div>
        <strong>{event.username ? `@${event.username}` : '알 수 없는 사용자'}</strong> {describeActivity(event)}
        {event.post && <span>{caption(event.post.caption, 40)}</span>}
      </div>
    </li>
  );
}

/** 표와 문장만 — 차트 없음. 댓글·DM 본문은 서버가 애초에 주지 않습니다. */
export function ActivityFeed() {
  const feed = useInfiniteQuery(eventsOptions);
  const events = feed.data?.pages.flatMap(page => page.events) ?? [];
  return (
    <Section aria-labelledby="activity-title">
      <h2 id="activity-title">최근 활동</h2>
      <p>DM이 안 갔다면 여기서 이유를 볼 수 있어요.</p>
      {feed.isPending && <p>불러오는 중…</p>}
      {feed.isError && <>
        <ErrorText role="alert">최근 활동을 불러오지 못했어요.</ErrorText>
        <SecondaryButton type="button" style={{ marginTop: 12 }} onClick={() => void feed.refetch()}>활동 다시 불러오기</SecondaryButton>
      </>}
      {feed.isSuccess && events.length === 0 && <p style={{ marginTop: 14 }}>아직 활동이 없어요. 자동 DM을 건 게시글에 댓글이 달리면 여기에 보여요.</p>}
      {events.length > 0 && <Rows aria-label="최근 활동 목록">{events.map(event => <Row key={event.id} event={event} />)}</Rows>}
      {feed.hasNextPage && <SecondaryButton type="button" style={{ marginTop: 12 }} disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
        {feed.isFetchingNextPage ? '불러오는 중…' : '더 보기'}
      </SecondaryButton>}
    </Section>
  );
}
