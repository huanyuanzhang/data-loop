import { Navigate, useLocation } from 'react-router-dom';
import { legacySimRedirect } from '../../constants/simulation';

/** 旧路由兼容重定向 */
export default function LegacySimRedirect() {
  const location = useLocation();
  const target = legacySimRedirect(location.pathname, location.search);
  if (!target) {
    return <Navigate to="/sim" replace />;
  }
  return <Navigate to={target} replace />;
}
