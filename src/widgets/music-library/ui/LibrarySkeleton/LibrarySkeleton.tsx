import s from "./LibrarySkeleton.module.scss";
export function LibrarySkeleton() {
  return (
    <div
      className={s.searchLoading}
      aria-label="Загружаем результаты поиска"
    >
      <h2>Библиотека</h2>
      <p>Загружаем вашу коллекцию...</p>
      <div className={s.skeletonList} aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div className={s.skeletonRow} key={index}>
            <span className={s.skeletonCover} />
            <span className={s.skeletonTrack}>
              <i />
              <i />
            </span>
            <span className={s.skeletonAlbum} />
          </div>
        ))}
      </div>
    </div>
  );
}
