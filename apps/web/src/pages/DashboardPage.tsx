import styled from '@emotion/styled';
import type { AutoDm } from '@ig/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { autoDmsOptions, rememberAutoDm, updateAutoDm } from '../api/autoDms';
import { accountOptions } from '../api/dashboard';
import { logout } from '../api/session';
import { ActivityFeed } from '../components/ActivityFeed';
import { caption } from '../components/AutoDmEditor';
import { Card, ErrorText, Narrow, PrimaryButton, Screen, SecondaryButton, Thumb } from '../components/ui';

const Header = styled.header`
  margin: 0 -18px 26px;
  padding: max(28px, calc(16px + env(safe-area-inset-top))) 24px 36px;
  color: white;
  background: linear-gradient(145deg,#2F72F3,#5B91FA);
  h1, p { width: min(100%, 980px); margin: 0 auto; }
  h1 { font-size: 24px; }
  p { margin-top: 6px; color: rgba(255,255,255,.88); font-size: 15px; }
`;
const Empty = styled(Card)`padding: 34px 24px; text-align: center; h2 { margin: 14px 0 8px; } p { margin: 0 0 24px; color: ${({ theme }) => theme.colors.muted}; line-height: 1.6; }`;
const List = styled.ul`list-style: none; margin: 18px 0 0; padding: 0; display: grid; gap: 12px;`;
const Row = styled(Card.withComponent('li'))`
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 16px;
  > div { min-width: 0; flex: 1; }
  h3 { margin: 0 0 4px; font-size: 15px; overflow-wrap: anywhere; }
  p { margin: 0; color: ${({ theme }) => theme.colors.muted}; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;
const Actions = styled.div`display: flex; gap: 8px; align-items: center; flex: none !important;`;
const Edit = styled.button`border: 0; background: none; color: ${({ theme }) => theme.colors.brand}; font-weight: 700; padding: 8px;`;
const Switch = styled.button<{ on: boolean }>`
  position: relative;
  width: 52px;
  height: 32px;
  border: 0;
  border-radius: 999px;
  background: ${({ on, theme }) => (on ? theme.colors.brand : '#C7D4EA')};
  transition: background 150ms ease;
  &::after { content: ''; position: absolute; top: 4px; left: ${({ on }) => (on ? '24px' : '4px')}; width: 24px; height: 24px; border-radius: 50%; background: white; transition: left 150ms ease; }
  &:disabled { opacity: .6; }
`;

function AutoDmRow({ autoDm }: { autoDm: AutoDm }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const toggle = useMutation({
    mutationFn: () => updateAutoDm(autoDm.id, { enabled: !autoDm.enabled }),
    onSuccess: ({ autoDm: saved }) => rememberAutoDm(client, saved),
  });
  const title = caption(autoDm.caption, 40);
  return (
    <Row>
      <Thumb boxSize={56}>{autoDm.thumbnailUrl && <img src={autoDm.thumbnailUrl} alt="" />}</Thumb>
      <div>
        <h3>{title}</h3>
        <p>{autoDm.enabled ? autoDm.followUpText : '꺼져 있어요'}</p>
        {toggle.error && <ErrorText role="alert">바꾸지 못했어요. 다시 시도해주세요.</ErrorText>}
      </div>
      <Actions>
        <Edit type="button" onClick={() => navigate(`/automations/${autoDm.id}`)} aria-label={`${title} 수정`}>수정</Edit>
        <Switch type="button" role="switch" on={autoDm.enabled} aria-checked={autoDm.enabled} aria-label={`${title} 자동 DM`}
          disabled={toggle.isPending} onClick={() => toggle.mutate()} />
      </Actions>
    </Row>
  );
}

export function DashboardPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const autoDms = useQuery(autoDmsOptions);
  const account = useQuery(accountOptions);
  const username = account.data?.account.username;
  const signOut = useMutation({
    mutationFn: () => logout(client, localStorage),
    onSuccess: () => navigate('/login', { replace: true }),
  });
  const add = () => navigate('/automations/new');
  const items = autoDms.data?.autoDms ?? [];
  return <Screen><Header><h1>댓글 자동 DM</h1>{username && <p>@{username} 연결됨</p>}</Header><Narrow>
    {autoDms.isPending && <Card style={{ padding: 24 }}><p>불러오는 중…</p></Card>}
    {autoDms.isError && <Card style={{ padding: 24 }}>
      <ErrorText role="alert">자동 DM 목록을 불러오지 못했어요.</ErrorText>
      <SecondaryButton type="button" style={{ marginTop: 16 }} onClick={() => void autoDms.refetch()}>다시 불러오기</SecondaryButton>
    </Card>}
    {autoDms.isSuccess && items.length === 0 && <Empty><span aria-hidden="true">✦</span><h2>첫 자동 DM을 만들어보세요</h2><p>게시글을 고르고 보낼 메시지만 적으면 준비가 끝나요.</p><PrimaryButton type="button" onClick={add}>자동 DM 추가</PrimaryButton></Empty>}
    {autoDms.isSuccess && items.length > 0 && <>
      <PrimaryButton type="button" onClick={add}>자동 DM 추가</PrimaryButton>
      <List aria-label="자동 DM 목록">{items.map(item => <AutoDmRow key={item.id} autoDm={item} />)}</List>
    </>}
    {autoDms.isSuccess && <ActivityFeed />}
    <SecondaryButton style={{ marginTop: 24 }} disabled={signOut.isPending} onClick={() => signOut.mutate()}>{signOut.isPending ? '로그아웃 중…' : '로그아웃'}</SecondaryButton>{signOut.error && <ErrorText role="alert">로그아웃하지 못했어요. 다시 시도해주세요.</ErrorText>}
  </Narrow></Screen>;
}
