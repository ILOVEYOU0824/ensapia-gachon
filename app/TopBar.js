// 두 화면이 같이 쓰는 상단 바
export default function TopBar({ active, children }) {
  return (
    <header className="topbar">
      <span className="brand">보상 문의 <b>도우미</b></span>
      <nav className="topnav">
        <a href="/" className={active === 'home' ? 'on' : ''}>문의 처리</a>
        <a href="/eval" className={active === 'eval' ? 'on' : ''}>테스트 결과</a>
      </nav>
      <span className="spacer" />
      {children}
    </header>
  );
}
