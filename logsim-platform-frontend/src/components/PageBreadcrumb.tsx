import { Breadcrumb } from 'antd';
import { Link } from 'react-router-dom';

export interface BreadcrumbItem {
  title: string;
  path?: string;
}

export default function PageBreadcrumb({ items }: { items: BreadcrumbItem[] }) {
  return (
    <Breadcrumb
      className="page-breadcrumb"
      items={items.map((item) => ({
        title: item.path ? <Link to={item.path}>{item.title}</Link> : item.title,
      }))}
    />
  );
}
