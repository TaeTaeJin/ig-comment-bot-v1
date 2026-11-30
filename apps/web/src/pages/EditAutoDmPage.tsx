import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { autoDmsOptions, rememberAutoDm, updateAutoDm } from '../api/autoDms';
import { AutoDmEditor } from '../components/AutoDmEditor';
import { PageHeader } from '../components/PageHeader';
import { Card, ErrorText, Narrow, Screen, SecondaryButton } from '../components/ui';

export function EditAutoDmPage() {
  const { id = '' } = useParams();
  const client = useQueryClient();
  const navigate = useNavigate();
  const autoDms = useQuery(autoDmsOptions);
  const save = useMutation({
    mutationFn: (settings: Parameters<typeof updateAutoDm>[1]) => updateAutoDm(id, settings),
    onSuccess: ({ autoDm }) => {
      rememberAutoDm(client, autoDm);
      navigate('/dashboard', { replace: true });
    },
  });
  const autoDm = autoDms.data?.autoDms.find(item => item.id === id);
  const back = () => navigate('/dashboard', { replace: true });

  return <Screen><PageHeader title="자동 DM 수정" /><Narrow style={{ marginTop: 20 }}>
    {autoDms.isPending && <Card style={{ padding: 24 }}><p>불러오는 중…</p></Card>}
    {autoDms.isError && <Card style={{ padding: 24 }}>
      <ErrorText role="alert">자동 DM을 불러오지 못했어요.</ErrorText>
      <SecondaryButton type="button" style={{ marginTop: 16 }} onClick={() => void autoDms.refetch()}>다시 불러오기</SecondaryButton>
    </Card>}
    {autoDms.isSuccess && !autoDm && <Card style={{ padding: 24 }}>
      <p>자동 DM을 찾을 수 없어요.</p>
      <SecondaryButton type="button" onClick={back}>목록으로</SecondaryButton>
    </Card>}
    {autoDm && <AutoDmEditor
      key={autoDm.id}
      post={autoDm}
      initial={autoDm}
      defaultPrivateReplyText={autoDms.data?.defaultPrivateReplyText ?? ''}
      submitLabel="저장"
      pending={save.isPending}
      error={save.error?.message}
      onSubmit={settings => save.mutate(settings)}
    />}
  </Narrow></Screen>;
}
