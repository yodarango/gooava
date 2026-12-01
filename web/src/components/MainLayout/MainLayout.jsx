import { BottomNav } from "./BottomNav/BottomNav";
import { Header } from "./Header/Header";
import { Outlet, useLocation } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";

// styles
import "./MainLayout.css";

export const MainLayout = () => {
  const [jumpRequest, setJumpRequest] = useState(null);
  const { pathname } = useLocation();
  const handleDateJump = useCallback((date) => setJumpRequest({ date }), []);

  useEffect(() => {
    setJumpRequest(null);
  }, [pathname]);

  return (
    <div className='main-layout-56yl'>
      <Header onDateJump={handleDateJump} />
      <main className='main-layout-56yl__content'>
        <Outlet context={{ jumpRequest }} />
      </main>
      <BottomNav />
    </div>
  );
};
