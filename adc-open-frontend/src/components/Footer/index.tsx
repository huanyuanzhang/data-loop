import React from 'react';

const Footer: React.FC = () => {
  return (
    <div className="px-6 py-4 text-xs text-white/40">
      ADC 开放平台 &copy; {new Date().getFullYear()}
    </div>
  );
};

export default Footer;
