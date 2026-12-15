import { useNavigate } from 'react-router-dom';
import { Button, Card, Flex, List, Space, Typography } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { useApp } from '../AppContext.js';
import { REVIEW_LEVEL_LABELS } from '../constants.js';
import { PageHeader, StudyStatusTag } from '../common.jsx';

export default function WorkbenchStudies() {
  const { studies, setStudyId } = useApp();
  const navigate = useNavigate();

  const enterStudy = (study) => {
    setStudyId(study.id);
    navigate(`/workbench/${study.id}`);
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <PageHeader title="参加的研究" subtitle="选择研究进入编码工作台" />
      <List
        dataSource={studies}
        split={false}
        locale={{ emptyText: '暂无可参与的研究' }}
        pagination={{
          pageSize: 20,
          showSizeChanger: false,
          showTotal: (t) => `共 ${t} 条`,
        }}
        renderItem={(study) => (
          <List.Item style={{ padding: '0 0 12px', borderBlockEnd: 'none' }}>
            <Card
              size="small"
              hoverable
              onClick={() => enterStudy(study)}
              style={{ width: '100%' }}
            >
              <Flex justify="space-between" align="center" gap={16} wrap="wrap">
                <Space direction="vertical" size={4} style={{ flex: 1, minWidth: 260 }}>
                  <Space size={8} wrap>
                    <Typography.Text code>{study.code}</Typography.Text>
                    <StudyStatusTag status={study.status} />
                  </Space>
                  <Typography.Text strong style={{ fontSize: 15 }}>
                    {study.name}
                  </Typography.Text>
                  <Space size={16} wrap>
                    <Typography.Text type="secondary">
                      申办方：{study.sponsor || '-'}
                    </Typography.Text>
                    <Typography.Text type="secondary">
                      复核层级：{REVIEW_LEVEL_LABELS[study.reviewLevel] || study.reviewLevel || '-'}
                    </Typography.Text>
                  </Space>
                </Space>
                <Button
                  type="link"
                  onClick={(e) => {
                    e.stopPropagation();
                    enterStudy(study);
                  }}
                >
                  进入编码工作台 <RightOutlined />
                </Button>
              </Flex>
            </Card>
          </List.Item>
        )}
      />
    </Space>
  );
}
