import clsx from "clsx";
import { Icon } from "@/shared/ui/Icon";
import s from "./AppSidebar.module.scss";
export type AppPage = "library" | "downloads";
export function AppSidebar({
  activePage,
  onNavigate,
}: {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
}) {
  return (
    <aside className={s.sidebar} aria-label="Главная навигация">
      <div className={s.brand}>
        <Icon name="music" />
        <div>
          <strong>aero</strong>
          <span>MUSIC</span>
        </div>
      </div>

      <div className={s.sectionLabel}>ВАША КОЛЛЕКЦИЯ</div>
      <nav className={s.nav}>
        <button
          className={clsx(
            s.navItem,
            activePage === "library" && s.activeNavItem,
          )}
          type="button"
          onClick={() => onNavigate("library")}
          aria-label="Библиотека"
          title="Библиотека"
          aria-current={activePage === "library" ? "page" : undefined}
        >
          <Icon name="music" />
          <span>Библиотека</span>
        </button>
        <button
          className={clsx(
            s.navItem,
            activePage === "downloads" && s.activeNavItem,
          )}
          type="button"
          onClick={() => onNavigate("downloads")}
          aria-label="Скачать музыку"
          title="Скачать музыку"
          aria-current={activePage === "downloads" ? "page" : undefined}
        >
          <Icon name="upload" />
          <span>Скачать музыку</span>
        </button>
      </nav>

      <div className={s.sidebarFooter}>Локально. Только ваша музыка.</div>
    </aside>
  );
}
