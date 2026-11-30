import styled from '@emotion/styled';
import type { InstagramPost } from '@ig/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { autoDmsOptions, createAutoDm, instagramPostsOptions, rememberAutoDm } from '../api/autoDms';
import { AutoDmEditor, caption } from '../components/AutoDmEditor';
import { PageHeader } from '../components/PageHeader';
import { Card, ErrorText, Hint, Narrow, Screen, SecondaryButton } from '../components/ui';

const Grid = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
`;
const Tile = styled.button`
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 16px;
  background: ${({ theme }) => theme.colors.brandSoft};
  color: ${({ theme }) => theme.colors.muted};
  font-size: 12px;
  img { display: block; width: 100%; height: 100%; object-fit: cover; }
  span { position: absolute; left: 6px; bottom: 6px; padding: 3px 8px; border-radius: 999px; color: white; background: rgba(18,24,38,.72); font-weight: 700; }
`;

function PostTile({ post, onPick }: { post: InstagramPost; onPick: () => void }) {
  const label = caption(post.caption, 30);
  return (
    <li>
      <Tile type="button" onClick={onPick} aria-label={post.autoDm ? `${label} · 자동 DM 있음` : label}>
        {post.thumbnailUrl ? <img src={post.thumbnailUrl} alt="" /> : label}
        {post.autoDm && <span aria-hidden="true">{post.autoDm.enabled ? '자동 DM 켜짐' : '자동 DM 꺼짐'}</span>}
      </Tile>
    </li>
  );
}

export function PostSelectPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const posts = useQuery(instagramPostsOptions);
  const autoDms = useQuery(autoDmsOptions);
  const [picked, setPicked] = useState<InstagramPost | null>(null);
  const save = useMutation({
    mutationFn: createAutoDm,
    onSuccess: ({ autoDm }) => {
      rememberAutoDm(client, autoDm);
      navigate('/dashboard', { replace: true });
    },
  });

  if (picked) {
    return <Screen><PageHeader title="보낼 DM" back={false} /><Narrow style={{ marginTop: 20 }}>
      <AutoDmEditor
        post={picked}
        defaultPrivateReplyText={autoDms.data?.defaultPrivateReplyText ?? ''}
        submitLabel="자동 DM 켜기"
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={settings => save.mutate({ mediaId: picked.id, ...settings })}
      />
      <SecondaryButton type="button" style={{ marginTop: 16 }} onClick={() => { save.reset(); setPicked(null); }}>다른 게시글 고르기</SecondaryButton>
    </Narrow></Screen>;
  }

  const list = posts.data?.posts ?? [];
  return <Screen><PageHeader title="게시글 고르기" /><Narrow style={{ marginTop: 20 }}>
    {posts.isPending && <Card style={{ padding: 24 }}><p>Instagram 게시글을 불러오는 중…</p></Card>}
    {posts.isError && <Card style={{ padding: 24 }}>
      <ErrorText role="alert">{posts.error.message}</ErrorText>
      <SecondaryButton type="button" style={{ marginTop: 16 }} onClick={() => void posts.refetch()}>다시 불러오기</SecondaryButton>
    </Card>}
    {posts.isSuccess && list.length === 0 && <Card style={{ padding: 24 }}><p>아직 게시글이 없어요. Instagram에 글을 올린 뒤 다시 와주세요.</p></Card>}
    {posts.isSuccess && list.length > 0 && <>
      <Hint style={{ margin: '0 4px 14px' }}>자동 DM을 걸 게시글을 골라주세요. 최근 게시글 50개까지 보여요.</Hint>
      <Grid aria-label="내 게시글">
        {list.map(post => <PostTile key={post.id} post={post}
          onPick={() => (post.autoDm ? navigate(`/automations/${post.autoDm.id}`) : setPicked(post))} />)}
      </Grid>
    </>}
  </Narrow></Screen>;
}
