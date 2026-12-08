# Общие стили

Sass-модули не выводят CSS самостоятельно. Компоненты подключают их через `@use`; selectors, layout и responsive rules остаются у компонента.

## Viewport

`_breakpoints.scss` — единственное место с числовыми границами viewport. В stylesheet компонента подключите его как `viewport` (относительный путь зависит от расположения файла):

```scss
@use "../../../../shared/styles/breakpoints" as viewport;

@include viewport.down(md) {
  // Mobile layout.
}

@include viewport.up(md) {
  // Desktop layout.
}

@include viewport.between(md, lg) {
  // Compact desktop layout.
}

@include viewport.down(md) {
  @include viewport.height-down(short) {
    // Mobile layout in a short viewport.
  }
}
```

| Width name | Верхняя граница |
| ---------- | --------------: |
| `xs`       |           360px |
| `sm`       |           560px |
| `compact`  |           720px |
| `md`       |           760px |
| `sidebar`  |          1000px |
| `lg`       |          1050px |
| `xl`       |          1100px |

`down(name)` включает верхнюю границу. `up(name)` начинается на 1px выше неё: `down(md)` — до 760px включительно, `up(md)` — от 761px. `between(md, lg)` — 761–1050px. Эта семантика сохраняет прежние media queries, включая их поведение на дробных размерах viewport; границы не округляются и не переводятся в rem.

`compact` и `sidebar` сохраняют прежние исключения downloader и sidebar. Их не следует автоматически заменять на ближайшие sm/md/lg: это изменит вёрстку. `height-down(short)` использует отдельную границу высоты 500px. Вложенные width/height mixins объединяются Sass в один media query.

Неизвестное имя или обратный диапазон вызывают ошибку компиляции. Числовые width/height media queries в компонентах заменяются этими mixins. Условия pointer, hover и prefers-reduced-motion остаются обычными media queries: они описывают возможности/настройки устройства.

## Палитры и текст

`_tokens.scss` содержит существующие default/warm palette maps и mixin `colors`. Область применения палитры выбирает владелец: global :root или корень страницы. `_mixins.scss` предоставляет `truncate-text` без собственных selectors и размеров.
