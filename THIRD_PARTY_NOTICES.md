# Лицензии и источники

Авторский код и учебные комментарии распространяются на условиях GPL-3.0-or-later. Полный текст GPL версии 3 находится в LICENSE. Для компонентов ниже действуют их исходные условия.

| Компонент | Версия и происхождение | Файлы и лицензия |
|---|---|---|
| python-chess, пакет chess | 1.11.2, Niklas Fiekas и участники. https://github.com/niklasf/python-chess | vendor/chess-1.11.2-py3-none-any.whl содержит исходный Python, метаданные и GPL-3.0-or-later |
| Stockfish.js и Stockfish | 19.0.1, nmrugg/stockfish.js и участники Stockfish. https://github.com/nmrugg/stockfish.js | static/stockfish, GPLv3. Поставляемое дерево исходников, сеть и описание сборки в third_party/stockfish |
| Дебютные записи | lichess-org/chess-openings, https://github.com/lichess-org/chess-openings | content/openings, CC0 1.0. Полный текст в COPYING.txt |
| Партия Морфи, Париж 1858 | Исторический протокол ходов, источник указан в content/SOURCES.md | Учебные комментарии добавлены авторами проекта |
| Шахматные фигуры и пиктограммы | Оригинальные векторные рисунки приложения | static/pieces.js и static/app.js, лицензия проекта |

Открытая модель точности Lichess использована как источник формул. Ссылки и отличия агрегации описаны в MATHEMATICS.md. Публичные сервисы Lichess и Chess.com запрашиваются по выбору пользователя; их массивы сыгранных партий не поставляются в архиве.

V2 использует опубликованные математические правила Lichess. Реализация вычислений на Python написана для проекта. Точные версии источников перечислены в ANALYSIS_MODELS.md. Источники наблюдений для исследовательских проверок перечислены в CALIBRATION.md и BENCHMARKS.md.
