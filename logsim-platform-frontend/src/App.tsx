import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import ApiErrorToastBridge from './components/ApiErrorToastBridge';
import { router } from './routes/router';
import { migrateLocalProjectBindings } from './utils/migrateLocalProjects';

export default function App() {
  useEffect(() => {
    void migrateLocalProjectBindings();
  }, []);

  return (
    <>
      <ApiErrorToastBridge />
      <RouterProvider router={router} />
    </>
  );
}
