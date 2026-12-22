import { App } from 'antd';
import { useEffect } from 'react';
import { setApiErrorNotifier } from '../api/apiNotify';

/** Connects axios API failures to Antd App.message toasts. */
export default function ApiErrorToastBridge() {
  const { message } = App.useApp();

  useEffect(() => {
    setApiErrorNotifier((text) => {
      message.error({ content: text, duration: 5 });
    });
    return () => setApiErrorNotifier(null);
  }, [message]);

  return null;
}
