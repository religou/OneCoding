import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Col, Descriptions, Form, Input, List, Modal, Row, Select, Space, Typography, message } from 'antd';
import { api, formatApiError } from '../api.js';
import { useApp } from '../AppContext.js';
import { REVIEW_LEVEL_LABELS } from '../constants.js';
import { Banner, ESignModal, ErrorAlert, FormError, LoadingBlock, PageHeader, SoftTag, StudyStatusTag } from '../common.jsx';

function DictCard({ title, d }) {
  return (
    <Card size="small" title={title} style={{ height: '100%' }}>
      {d ? (
        <Descriptions size="small" column={1}>
          <Descriptions.Item label="名称">{d.name}</Descriptions.Item>
          <Descriptions.Item label="版本">{d.version}</Descriptions.Item>
          <Descriptions.Item label="语言">{d.language || '-'}</Descriptions.Item>
          <Descriptions.Item label="来源">{d.source || '-'}</Descriptions.Item>
          <Descriptions.Item label="数据性质">
            {d.isDemo ? <SoftTag color="orange">演示数据</SoftTag> : <SoftTag color="green">正式授权数据</SoftTag>}
          </Descriptions.Item>
        </Descriptions>
      ) : <Typography.Text type="secondary">未绑定</Typography.Text>}
    </Card>
  );
}

const LOCK_NOTICES = [
  '锁库操作须电子签名（重新输入登录密码）并记录审计日志。',
  '锁库后术语状态统一更新为“已锁定”。',
  '若存在未完成复核的术语或未关闭质疑，锁库将被拒绝并列出阻塞项。',
];

export default function StudyConfig() {
  const { studyId, user, refreshMe } = useApp();
  const [data, setData] = useState(null);
  const [reviewLevel, setReviewLevel] = useState('');
  const [aiMode, setAiMode] = useState('suggestion');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [esignOpen, setEsignOpen] = useState(false);

  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockSubmitting, setUnlockSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api(`/api/studies/${studyId}`);
      setData(res);
      setReviewLevel(res.study.reviewLevel);
      setAiMode(res.study.aiMode);
    } catch (err) {
      setError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, [studyId]);

  useEffect(() => {
    load();
  }, [load]);

  const s = data ? data.study : null;
  const canManage = ['admin', 'study_manager'].includes(user.role);
  const locked = s ? s.status === 'locked' : false;
  const editable = Boolean(s && canManage && !['locked', 'closed', 'archived'].includes(s.status));

  const saveConfig = async () => {
    setSaving(true);
    try {
      await api(`/api/studies/${studyId}`, { method: 'PUT', body: { reviewLevel, aiMode } });
      message.success('研究配置已保存并记录审计日志');
      await refreshMe();
      await load();
    } catch (err) {
      message.error(formatApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const openUnlock = () => {
    setUnlockReason('');
    setUnlockPassword('');
    setUnlockError('');
    setUnlockOpen(true);
  };

  const submitUnlock = async () => {
    setUnlockError('');
    if (!unlockReason.trim()) {
      setUnlockError('解锁必须填写理由');
      return;
    }
    if (!unlockPassword) {
      setUnlockError('请输入登录密码');
      return;
    }
    setUnlockSubmitting(true);
    try {
      await api(`/api/studies/${studyId}/unlock`, {
        method: 'POST',
        body: { reason: unlockReason.trim(), password: unlockPassword },
      });
      setUnlockOpen(false);
      message.success('研究已解锁');
      await refreshMe();
      await load();
    } catch (err) {
      setUnlockError(formatApiError(err));
    } finally {
      setUnlockSubmitting(false);
    }
  };

  if (loading && !data) return <LoadingBlock />;
  if (error && !data) return <ErrorAlert error={error} />;
  if (!data) return null;

  const levelOptions = (data.reviewLevels || []).map((k) => ({ value: k, label: REVIEW_LEVEL_LABELS[k] || k }));

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <PageHeader
        title="研究配置与锁库"
        meta={(
          <>
            <StudyStatusTag status={s.status} />
            <Typography.Text type="secondary">{s.code} · {s.name}</Typography.Text>
            <Typography.Text type="secondary">申办方：{s.sponsor || '-'}</Typography.Text>
          </>
        )}
      />

      <Row gutter={[16, 16]} align="top">
        <Col xs={24} lg={13}>
          <Card title="编码流程配置">
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              {!canManage ? (
                <Banner type="neutral">仅系统管理员 / 研究管理员可修改研究配置；当前为只读视图。</Banner>
              ) : null}
              {['locked', 'closed', 'archived'].includes(s.status) ? (
                <Banner type="neutral">研究已锁库/关闭/归档，配置不可直接修改；如需修改须先解锁。</Banner>
              ) : null}
              <Form layout="vertical" requiredMark={false}>
                <Form.Item label="复核层级">
                  <Select
                    value={reviewLevel}
                    onChange={setReviewLevel}
                    disabled={!editable}
                    options={levelOptions}
                    style={{ width: '100%' }}
                  />
                </Form.Item>
                <Typography.Paragraph type="secondary" style={{ marginTop: -16 }}>
                  流程顺序固定为：编码 → 复核员复核 →（可选）医学审核 →（可选）申办方审批。已批准记录不受后续配置变更影响。
                </Typography.Paragraph>
                <Form.Item label="AI 模式">
                  <Select
                    value={aiMode}
                    onChange={setAiMode}
                    disabled={!editable}
                    style={{ width: '100%' }}
                    options={[
                      { value: 'suggestion', label: '仅建议（suggestion，默认）' },
                      { value: 'shadow', label: '影子模式（shadow，不影响正式记录）' },
                    ]}
                  />
                </Form.Item>
              </Form>
              <Banner type="neutral">
                <Typography.Text strong>自动编码未启用：</Typography.Text>
                按需求 FR-3.21 / OI-10 / OI-12，须完成词典授权、提示词与模型验证、金标准测试及提速效果验收，并通过变更控制后才可启用自动编码。当前所有 AI 结果仅作为建议，必须人工确认。
              </Banner>
              {editable ? <Button type="primary" loading={saving} onClick={saveConfig}>保存配置</Button> : null}
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={11}>
          <Card title="研究锁库">
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Banner type={locked ? 'info' : 'neutral'}>
                {locked
                  ? (
                    <Typography.Text>
                      <Typography.Text strong>研究已锁库。</Typography.Text>
                      所有术语处于锁定状态，不可编码、复核或发起质疑；解锁需管理员电子签名并填写理由。
                    </Typography.Text>
                  )
                  : (
                    <Typography.Text>
                      <Typography.Text strong>研究进行中。</Typography.Text>
                      锁库前系统执行完整性检查，要求所有术语均已完成复核且无未关闭质疑。
                    </Typography.Text>
                  )}
              </Banner>
              <List
                size="small"
                split={false}
                dataSource={LOCK_NOTICES}
                renderItem={(x) => (
                  <List.Item style={{ padding: '3px 0' }}>
                    <Typography.Text type="secondary">• {x}</Typography.Text>
                  </List.Item>
                )}
              />
              {canManage ? (
                locked ? (
                  <Button onClick={openUnlock}>解锁研究…</Button>
                ) : (
                  <Button type="primary" onClick={() => setEsignOpen(true)}>执行锁库前检查并锁库…</Button>
                )
              ) : <Typography.Text type="secondary">当前角色无权执行锁库/解锁操作。</Typography.Text>}
            </Space>
          </Card>
        </Col>
      </Row>

      <Card
        title="绑定词典"
        extra={<Typography.Text type="secondary">正式上线前须导入已授权 MedDRA / WHO Drug 版本并完成验证</Typography.Text>}
      >
        <Row gutter={[12, 12]}>
          <Col xs={24} md={12}><DictCard title="MedDRA" d={s.meddra} /></Col>
          <Col xs={24} md={12}><DictCard title="WHO Drug" d={s.whodrug} /></Col>
        </Row>
      </Card>

      <ESignModal
        open={esignOpen}
        title="研究锁库 · 电子签名"
        actionLabel="签署并执行锁库"
        onClose={() => setEsignOpen(false)}
        detail={(
          <Banner type="neutral">
            <Space direction="vertical" size={2}>
              <Typography.Text>
                研究：<Typography.Text strong>{s.code} · {s.name}</Typography.Text>
              </Typography.Text>
              <Typography.Text>系统将检查所有术语是否已复核完成、是否存在未关闭质疑。检查通过后研究状态变为“已锁库”。</Typography.Text>
            </Space>
          </Banner>
        )}
        onConfirm={async (password) => {
          await api(`/api/studies/${studyId}/lock`, {
            method: 'POST',
            body: { password, reason: '锁库前检查通过，执行锁库' },
          });
          message.success('研究已锁库');
          await refreshMe();
          await load();
        }}
      />

      <Modal
        open={unlockOpen}
        title="研究解锁"
        width={560}
        onCancel={() => (unlockSubmitting ? null : setUnlockOpen(false))}
        footer={[
          <Button key="cancel" onClick={() => setUnlockOpen(false)} disabled={unlockSubmitting}>取消</Button>,
          <Button key="ok" type="primary" loading={unlockSubmitting} onClick={submitUnlock}>签署并解锁</Button>,
        ]}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Banner type="neutral">
            <Typography.Text strong>解锁研究：</Typography.Text>
            {s.code} · {s.name}。解锁后状态为“已锁定”的术语将恢复为“已复核”，可继续修改/质疑；操作须填写理由并电子签名。
          </Banner>
          <Form layout="vertical" requiredMark={false}>
            <Form.Item label="解锁理由">
              <Input.TextArea
                rows={3}
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                placeholder="请填写解锁原因（必填）"
              />
            </Form.Item>
            <Form.Item label="登录密码" style={{ marginBottom: 0 }}>
              <Input.Password
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                onPressEnter={submitUnlock}
                autoComplete="current-password"
                placeholder="电子签名密码确认"
              />
            </Form.Item>
          </Form>
          <FormError message={unlockError} />
        </Space>
      </Modal>
    </Space>
  );
}
