/**
 * 打标台登录页 /station/:planNo
 * 流程：输入访问码 → 选车 → open-task → 进入面板
 * 同一访问码同一天只需二级校验一次，后续选车直接进入打标台
 */
import { LockOutlined, CarOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Spin, Tag, message } from 'antd';
import { useEffect, useState } from 'react';
import { history, useParams } from '@umijs/max';
import { saveStationToken, saveTaskInfo, stationLogin, stationOpenTask } from './service';
import { useStyles } from './style';
import type { LoginResp } from './types';

const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

type Stage = 'code' | 'vehicles' | 'opening';

// ============ 二级校验缓存（localStorage，按访问码+日期） ============

const VERIFIED_PREFIX = 'station_verified_';

function getTodayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function isVerifiedToday(accessCode: string): boolean {
  return localStorage.getItem(`${VERIFIED_PREFIX}${accessCode}_${getTodayStr()}`) === '1';
}

function markVerifiedToday(accessCode: string): void {
  localStorage.setItem(`${VERIFIED_PREFIX}${accessCode}_${getTodayStr()}`, '1');
}

export default function StationLogin() {
  const params = useParams<{ token: string }>();
  const planNo = params.token ?? '';
  const { styles } = useStyles();
  const [messageApi, ctxHolder] = message.useMessage();
  const [stage, setStage] = useState<Stage>('code');
  const [code, setCode] = useState('');
  const [codeTip, setCodeTip] = useState('');
  const [loginData, setLoginData] = useState<LoginResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // 选车二次确认
  const [selectedVehicle, setSelectedVehicle] = useState('');
  const [confirmInput, setConfirmInput] = useState('');
  const [confirmOk, setConfirmOk] = useState(false);

  // 归一化访问码（大写、去空格和连字符）
  const normalizedCode = code.toUpperCase().replace(/[\s-]/g, '');
  // 同一访问码同一天是否已验证二级校验
  const verifiedToday = isVerifiedToday(normalizedCode);

  useEffect(() => {
    if (!normalizedCode) { setCodeTip(''); return; }
    if (!CODE_RE.test(normalizedCode)) { setCodeTip('访问码为 8 位数字与大写字母，不含 I 和 O'); return; }
    setCodeTip('');
  }, [normalizedCode]);

  const handleLogin = async () => {
    if (!CODE_RE.test(normalizedCode)) return;
    setLoading(true);
    setError(null);
    try {
      const res = await stationLogin({ accessCode: normalizedCode, planNo });
      setLoginData(res);
      setStage('vehicles');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectVehicle = (vehicleNo: string) => {
    setSelectedVehicle(vehicleNo);
    setConfirmInput('');
    setConfirmOk(false);
    // 同一访问码同一天已验证过，选车后直接进入打标台，跳过二级校验
    if (loginData && isVerifiedToday(normalizedCode)) {
      openTask(vehicleNo);
    }
  };

  /** 调用 open-task 并跳转面板 */
  const openTask = async (vehicleNo: string) => {
    if (!loginData) return;
    setLoading(true);
    setStage('opening');
    try {
      const task = await stationOpenTask({
        stationToken: loginData.stationToken,
        vehicleNo,
      });
      // 保存 stationToken 和 open-task 响应到 sessionStorage
      saveStationToken(loginData.stationToken);
      saveTaskInfo(task);
      // 标记今日已验证（二级校验通过或已验证缓存命中）
      markVerifiedToday(normalizedCode);
      history.push(`/station/${planNo}/panel`);
    } catch (e) {
      messageApi.error((e as Error).message);
      setStage('vehicles');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmVehicle = async () => {
    if (!loginData || !confirmOk) return;
    await openTask(selectedVehicle);
  };

  // 失效链接
  if (error && stage === 'code' && error.includes('失效')) {
    return (
      <div className={styles.deadState}>
        <div className={styles.deadBox}>
          <LockOutlined style={{ fontSize: 36, color: '#ff4d4f' }} />
          <div style={{ fontSize: 17, fontWeight: 700, margin: '12px 0 6px' }}>链接已失效</div>
          <div className={styles.note}>{error}</div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.loginWrap}>
      {ctxHolder}
      <Spin spinning={loading} >
        <div className={styles.loginCard}>
          {stage === 'code' && (
            <>
              <div className={styles.loginTitle}>打标台</div>
              <div className={styles.loginSub}>请输入绑定个人身份的 8 位访问码</div>

              <div className={styles.loginInfo}>
                <div className={styles.loginInfoRow}>
                  <span className={styles.loginInfoKey}>计划号</span>
                  <span className={styles.mono}>{planNo}</span>
                </div>
              </div>

              <Input
                className={styles.codeInput}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === 'Enter' && !codeTip && code) handleLogin(); }}
                placeholder="人员访问码"
                maxLength={12}
                autoComplete="off"
                spellCheck={false}
              />
              <div style={{ minHeight: 20, marginTop: 6, fontSize: 12, color: '#ff4d4f' }}>{codeTip}</div>

              {error && <Alert type="error" message={error} showIcon style={{ marginTop: 8, borderRadius: 8 }} />}

              <Button
                type="primary"
                size="large"
                block
                disabled={!!codeTip || !code}
                onClick={handleLogin}
                style={{ marginTop: 14, height: 44, borderRadius: 8, fontWeight: 600 }}
              >
                验证并选择车辆
              </Button>
            </>
          )}

          {stage === 'vehicles' && loginData && (
            <>
              <div className={styles.loginTitle}>
                <CarOutlined style={{ marginRight: 8 }} />
                选择车辆
              </div>
              <div className={styles.loginSub}>
                计划：<b style={{ color: '#2f54eb' }}>{loginData.planName}</b> · 打标人员：{loginData.tagger}
              </div>

              <div className={styles.loginInfo}>
                <div className={styles.loginInfoRow}>
                  <span className={styles.loginInfoKey}>可打标日期</span>
                  <span>{loginData.dateFrom} ~ {loginData.dateTo}</span>
                </div>
              </div>

              <div style={{ marginTop: 14 }}>
                {loginData.vehicleScope.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={[styles.vehicleBtn, selectedVehicle === v ? styles.vehicleBtnResume : ''].filter(Boolean).join(' ')}
                    onClick={() => handleSelectVehicle(v)}
                  >
                    <span className={styles.mono} style={{ fontWeight: 600 }}>{v}</span>
                    <Tag color={selectedVehicle === v ? 'success' : 'blue'} style={{ marginInlineEnd: 0 }}>
                      {selectedVehicle === v ? '已选中' : '选择'}
                    </Tag>
                  </button>
                ))}
              </div>

              {selectedVehicle && !verifiedToday && (
                <div className={styles.confirmBox}>
                  <div className={styles.note} style={{ marginBottom: 8 }}>
                    为防止选错车辆，请重新输入所选车编号进行确认
                  </div>
                  <Input
                    className={styles.mono}
                    value={confirmInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfirmInput(val);
                      setConfirmOk(val === selectedVehicle);
                    }}
                    placeholder={`重新输入车编号，如 ${selectedVehicle}`}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <div style={{ minHeight: 20, marginTop: 6, fontSize: 12, color: confirmOk ? '#52c41a' : '#ff4d4f' }}>
                    {confirmInput && (confirmOk ? '与所选车辆一致，可以开始打标' : `与所选车辆 ${selectedVehicle} 不一致，请逐位核对`)}
                  </div>
                  <Button
                    type="primary"
                    size="large"
                    block
                    disabled={!confirmOk}
                    onClick={handleConfirmVehicle}
                    style={{ marginTop: 10, height: 42, borderRadius: 8 }}
                  >
                    确认无误，开始打标
                  </Button>
                </div>
              )}

              {selectedVehicle && verifiedToday && (
                <div className={styles.note} style={{ marginTop: 8, color: '#52c41a' }}>
                  今日已验证，正在进入打标台…
                </div>
              )}

              <div className={styles.note} style={{ marginTop: 12 }}>
                同一车辆同一业务日期只允许一个进行中作业。
              </div>
            </>
          )}
        </div>
      </Spin>
    </div>
  );
}
