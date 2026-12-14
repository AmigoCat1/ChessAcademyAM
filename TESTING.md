# Проверка выпуска V3

Из корня проекта выполните:

```sh
python -m pip install --no-index --find-links vendor -r requirements.txt
python -m unittest discover -s tests
node --test tests/*.mjs tests/js/*.mjs
python build.py
```

В Linux прошли 60 тестов Python и 15 тестов JavaScript. Проверены HTTP API, экспорт и повторный импорт PGN, Stockfish WASM, белая перспектива оценки, мат, классификация, фильтры статистики и легальность дерева всех учебных глав. Проверка ZIP входит в build.py.

Для сквозной проверки интерфейса запустите сервер и выполните `python benchmarks/browser_check.py URL ПУТЬ_К_CHROMIUM`. В рабочем окружении отсутствовал исполняемый файл Chromium. Сохранение после перезагрузки браузера и навигация назад/вперёд требуют проверки в браузере.

Render использует Dockerfile и проверяет /api/engine. Сборку контейнера и запуск на Render следует проверить отдельно. Docker в окружении проверки отсутствовал.
