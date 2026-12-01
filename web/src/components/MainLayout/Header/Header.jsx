import { useAppContext } from "../../../views/context/appContextProvider";
import { jumpMonthOffset, parseJumpDate } from "../../../views/finances/Layout/dateJump";
import {
  ROUTE_FINANCES,
  ROUTE_CALENDAR,
  ROUTE_HOME,
  ROUTE_ME,
} from "@constants";
import { Link, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { Thumbnail } from "@ds";
import { avatars } from "@images";
import gooavaLogo from "../../../../public/logo.png";

// styles
import "./Header.css";

// the page's title lives in the header — driven by the current route
const PAGE_TITLES = {
  [ROUTE_HOME]: "Home",
  [ROUTE_CALENDAR]: "Calendar",
  [ROUTE_ME]: "Profile",
};

const FinanceDateJump = ({ onDateJump }) => {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!draft.trim()) return;
    const timer = setTimeout(() => {
      const date = parseJumpDate(draft);
      if (!date) {
        setError("Enter a valid date, such as 12/15, 15, or Dec 15.");
        return;
      }
      const offset = jumpMonthOffset(date);
      if (offset < -4 || offset >= 120) {
        setError("Choose a date within the last 4 months or next 10 years.");
        return;
      }
      setError("");
      onDateJump(date);
    }, 3000);
    return () => clearTimeout(timer);
  }, [draft, onDateJump]);

  return (
    <div className='app-header-56yl__date-jump'>
      <label htmlFor='finances-date-jump'>Jump to date</label>
      <div className='app-header-56yl__date-controls'>
        <input
          id='finances-date-jump'
          value={draft}
          onChange={(event) => { setDraft(event.target.value); setError(""); }}
          placeholder='MM/DD, 15, Dec 15…'
          aria-invalid={!!error}
          aria-describedby={error ? "finances-date-error" : undefined}
          autoComplete='off'
          type='text'
        />
      </div>
      {error && <span id='finances-date-error' className='app-header-56yl__date-error' role='alert'>{error}</span>}
    </div>
  );
};

export const Header = ({ onDateJump }) => {
  const { state } = useAppContext();
  const { user } = state;
  const { pathname } = useLocation();
  const pageTitle = PAGE_TITLES[pathname] || "";

  const avatar = avatars.find((a) => a.pathName === user?.avatar) || null;

  return (
    <>
      <div className='app-header-56yl__spacer'></div>
      <header className='app-header-56yl'>
        <div className='app-header-56yl__container'>
          <Link to={ROUTE_HOME} className='app-header-56yl__brand'>
            <div className='app-header-56yl__logo'>
              <img src={gooavaLogo} alt='Gooava Logo' className='logo' />
            </div>
          </Link>

          {pageTitle && (
            <h1 className='app-header-56yl__page-title'>{pageTitle}</h1>
          )}

          {/* profile shortcut — avatar + username, links to the /me page */}
          <Link
            to={ROUTE_ME}
            className='app-header-56yl__avatar-container'
            aria-label='My profile'
          >
            {avatar ? (
              <Thumbnail
                src={avatar.image}
                alt={`${user.first_name || "User"}'s avatar`}
                className='app-header-56yl__avatar'
                width='40px'
              />
            ) : (
              <span className='app-header-56yl__avatar-fallback'>
                {(user?.first_name?.[0] || "?").toUpperCase()}
              </span>
            )}
            <span className='app-header-56yl__username'>{user?.username}</span>
          </Link>
        </div>
        {pathname === ROUTE_FINANCES && <FinanceDateJump onDateJump={onDateJump} />}
      </header>
    </>
  );
};
