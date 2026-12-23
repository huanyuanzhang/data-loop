export function BrandLogo() {
  // BASE_URL 感知：配了 VITE_APP_BASE（嵌入门户构建）后绝对路径 /logo.png 会 404
  const logoSrc = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/logo.png`
  return (
    <div className="brand-logo" aria-label="DeepWay">
      <img className="brand-logo-image" src={logoSrc} alt="DeepWay" />
    </div>
  )
}
