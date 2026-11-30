import styled from '@emotion/styled';
import { zodResolver } from '@hookform/resolvers/zod';
import { autoDmFormSchema, toAutoDmSettings, type AutoDmForm, type AutoDmSettings } from '@ig/shared';
import { useForm } from 'react-hook-form';
import { Card, ErrorText, Field, Hint, Label, PrimaryButton, Thumb, TextArea } from './ui';

const Post = styled.div`
  display: flex;
  gap: 14px;
  align-items: center;
  margin-bottom: 24px;
  p { margin: 0; color: ${({ theme }) => theme.colors.muted}; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
  a { color: ${({ theme }) => theme.colors.brand}; font-size: 14px; }
`;
const Form = styled(Card.withComponent('form'))`padding: 24px 22px;`;
const Advanced = styled.details`
  margin: 22px 0 26px;
  summary { cursor: pointer; color: ${({ theme }) => theme.colors.muted}; font-weight: 700; }
  > div { margin-top: 18px; display: grid; gap: 20px; }
`;

export type EditorPost = { permalink: string; caption: string | null; thumbnailUrl: string | null };

export function caption(text: string | null, max = 60) {
  if (!text) return '캡션 없는 게시글';
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

export function AutoDmEditor({ post, initial, defaultPrivateReplyText, submitLabel, pending, error, onSubmit }: {
  post: EditorPost;
  initial?: AutoDmSettings;
  defaultPrivateReplyText: string;
  submitLabel: string;
  pending: boolean;
  error?: string | null;
  onSubmit: (settings: AutoDmSettings) => void;
}) {
  const advancedUsed = Boolean(initial?.privateReplyText || initial?.triggerKeywords.length);
  const { register, handleSubmit, formState: { errors } } = useForm<AutoDmForm>({
    resolver: zodResolver(autoDmFormSchema),
    defaultValues: {
      followUpText: initial?.followUpText ?? '',
      privateReplyText: initial?.privateReplyText ?? '',
      keywords: initial?.triggerKeywords.join(', ') ?? '',
    },
  });
  return (
    <Form noValidate onSubmit={handleSubmit(values => onSubmit(toAutoDmSettings(values)))}>
      <Post>
        <Thumb>{post.thumbnailUrl && <img src={post.thumbnailUrl} alt="" />}</Thumb>
        <div>
          <p>{caption(post.caption, 80)}</p>
          <a href={post.permalink} target="_blank" rel="noreferrer">Instagram에서 보기</a>
        </div>
      </Post>

      <Label htmlFor="followUpText">보낼 DM</Label>
      <TextArea id="followUpText" placeholder="예: 신청 양식 링크는 여기 있어요 👉 ..." aria-invalid={Boolean(errors.followUpText)} {...register('followUpText')} />
      {errors.followUpText
        ? <ErrorText role="alert">{errors.followUpText.message}</ErrorText>
        : <Hint>이 게시글에 댓글을 단 분이 첫 메시지에 답하면 이 내용이 DM으로 가요.</Hint>}

      <Advanced open={advancedUsed}>
        <summary>고급 설정</summary>
        <div>
          <div>
            <Label htmlFor="keywords">이 단어가 들어간 댓글에만 보내기</Label>
            <Field id="keywords" placeholder="예: 예약, 신청" aria-invalid={Boolean(errors.keywords)} {...register('keywords')} />
            {errors.keywords ? <ErrorText role="alert">{errors.keywords.message}</ErrorText> : <Hint>쉼표로 구분해요. 비우면 모든 댓글에 보내요.</Hint>}
          </div>
          <div>
            <Label htmlFor="privateReplyText">첫 메시지</Label>
            <TextArea id="privateReplyText" style={{ minHeight: 96 }} placeholder={defaultPrivateReplyText} aria-invalid={Boolean(errors.privateReplyText)} {...register('privateReplyText')} />
            {errors.privateReplyText
              ? <ErrorText role="alert">{errors.privateReplyText.message}</ErrorText>
              : <Hint>댓글을 달면 바로 가는 메시지예요. 비우면 위 회색 문구가 가요.</Hint>}
          </div>
        </div>
      </Advanced>

      <PrimaryButton type="submit" disabled={pending}>{pending ? '저장 중…' : submitLabel}</PrimaryButton>
      {error && <ErrorText role="alert">{error}</ErrorText>}
    </Form>
  );
}
