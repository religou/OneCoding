export const STATUS_LABELS = {
  pending: '待编码',
  coded: '待复核',
  reviewed: '已复核',
  locked: '已锁定',
  returned: '已退回',
  queried: '质疑中',
  on_hold: '暂挂',
  invalid: '失效',
};

export const FORM_LABELS = {
  AE: 'AE 不良事件',
  MH: 'MH 既往病史',
  CM: 'CM 合并用药',
  CM_INDICATION: 'CM 适应症',
};

export const REVIEW_LEVEL_LABELS = {
  single: '单人编码',
  coder_reviewer: '编码 + 复核',
  coder_reviewer_medical: '编码 + 复核 + 医学审核',
  coder_reviewer_medical_sponsor: '编码 + 复核 + 医学审核 + 申办方审批',
};

export const STAGE_LABELS = {
  reviewer: '复核员复核',
  medical: '医学审核',
  sponsor: '申办方审批',
  done: '已完成',
};

export const ROLE_LABELS = {
  admin: '系统管理员',
  study_manager: '研究管理员',
  coder: '编码员',
  reviewer: '复核员',
  medical_reviewer: '医学审核员',
  sponsor_approver: '申办方审批人',
  read_only: '只读用户',
};

export const SUG_STATUS_LABELS = {
  none: '未生成',
  processing: '生成中',
  ready: '已生成',
  failed: '失败',
  expired: '已过期',
};

export const SOURCE_LABELS = {
  synonym: '同义词精确匹配',
  exact: '词典精确匹配',
  AI: '大模型候选排序',
  ai: '大模型辅助',
  heuristic: '启发式候选排序',
  manual: '人工检索选择',
  none: '未命中候选',
  pending: '处理中',
  error: '失败',
  template: '词典模板',
};

export const REVIEW_STATUS_LABELS = {
  pending: '待复核',
  reviewer_approved: '复核通过（待下一级）',
  medical_approved: '医学审核通过（待下一级）',
  sponsor_approved: '申办方审批通过（待下一级）',
  approved: '已批准',
  returned: '已退回',
};

export const STUDY_STATUS_LABELS = {
  active: '进行中',
  locked: '已锁库',
  closed: '已关闭',
  archived: '已归档',
};

export const QUERY_STATUS_LABELS = {
  open: '待答复',
  answered: '已答复待关闭',
  closed: '已关闭',
};

export const SYN_STATUS_LABELS = {
  draft: '待审批',
  active: '已启用',
  disabled: '已停用',
};

export const CTX_LABELS = {
  sae: 'SAE',
  severity: '严重程度',
  route: '给药途径',
  indication: '适应症/指征',
  dosage: '剂量',
  dose: '剂量',
  unit: '单位',
  ongoing: '持续中',
  outcome: '转归',
  related_cm: '相关合并用药',
};

export const ACTION_LABELS = {
  'auth.login': '登录系统',
  'auth.logout': '退出登录',
  'terms.imported': '批量导入术语',
  'suggestion.requested': '请求预编码',
  'suggestion.generated': '生成预编码建议',
  'suggestion.failed': '预编码失败',
  'coding.created': '提交编码',
  'coding.revised': '修改编码',
  'coding.reviewed': '复核批准',
  'coding.review_modified': '复核修改并批准',
  'coding.returned': '退回修改',
  'query.created': '发起质疑',
  'query.answered': '答复质疑',
  'query.closed': '关闭质疑',
  'synonym.created': '新增同义词',
  'synonym.approved': '审批同义词',
  'synonym.disabled': '停用同义词',
  'study.config_updated': '更新研究配置',
  'study.locked': '研究锁库',
  'study.unlocked': '研究解锁',
  'report.exported': '导出报表',
  'settings.ai_updated': '更新 AI 配置',
};

export const VIEW_TITLES = {
  dashboard: '工作概览',
  workbench: '编码工作台',
  dictionary: '词典检索',
  dictionaries: '官方词典管理',
  queries: '质疑管理',
  synonyms: '同义词管理',
  reports: '报表与导出',
  audit: '审计追踪',
  study: '研究配置与锁库',
  ai: 'AI 设置',
};

export const QUERY_TYPES = ['通用澄清', '术语描述不清', '多概念/复合术语', '源数据缺失', '编码疑问'];
export const QUERY_REASONS = ['描述不清', '多概念', '缺少部位/性质', '与既往史不一致', '药品名称不规范', '其他'];

export function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('zh-CN', { hour12: false });
}

export function pct(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '-';
  return `${Math.round(Number(v) * 100)}%`;
}

export function candidateDetail(c) {
  if (!c) return '';
  if (c.dictType === 'whodrug' || c.mpid) {
    return `成分：${c.ingredientZh || c.ingredient || '-'}${c.ingredient && c.ingredientZh ? ` (${c.ingredient})` : ''} · ATC：${c.atcCode || '-'}${c.atcName ? ` ${c.atcName}` : ''} · 剂型：${c.dosageFormZh || c.dosageForm || '-'}${c.herbFlag ? ' · 草药制剂' : ''}`;
  }
  return `PT：${c.ptNameZh || c.ptName || '-'} (${c.ptCode || '-'}) · HLT：${c.hltNameZh || c.hltName || '-'} · SOC：${c.socNameZh || c.socName || '-'}`;
}
