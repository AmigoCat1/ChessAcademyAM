# Stockfish.js 19.0.1

В составе приложения поставляется неизменённый однопоточный Stockfish 19 Lite WASM из пакета stockfish@19.0.1. Файлы движка и оригинальная лицензия GPLv3 находятся в static/stockfish. Файл .js поддерживает запуск как классический браузерный Worker и как процесс Node с текстовым протоколом UCI.

Полное дерево исходного кода порта из тега v19.0.1 находится в stockfish-js-v19.0.1-source.tar.gz, включая исходники Stockfish, JavaScript для Emscripten, скрипты сборки, авторство и текст лицензии. Соответствующая сеть включена отдельно в nn-61e7af4bb97d.nnue. Файл извлечён из инициализированного сегмента данных WASM, SHA-256 сверена с именем сети из src/evaluate.h.

Для собственной сборки распакуйте исходники, скопируйте сеть в каталог src, установите Emscripten 6.0.9, Node и make. Из корня распакованного дерева выполните npm run build-single-lite. Полный перечень инструментов и опций находится в оригинальном README и build.js. Приложение использует готовые бинарные файлы из официального npm-пакета. Сборка компилятора и самостоятельная перекомпиляция движка в этот проект не входят.

Оригинальный релиз: https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.1

Исходники: https://github.com/nmrugg/stockfish.js/tree/v19.0.1

Сеть: https://tests.stockfishchess.org/nns?network_name=nn-61e7af4bb97d

SHA-256 включённых файлов:
0b383d5a63da644f628d99c33976ea6487ed89aaa59f0b3257992deac1171e6b  static/stockfish/Copying.txt
ccb130d7ff29408531c47d859a49f91d59d4f482d05a53eb1a3231a4f624c91a  static/stockfish/stockfish-19-lite-single.js
ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de  static/stockfish/stockfish-19-lite-single.wasm
a18aa8a871f5265014b110b3e07804ff3637899d2e189be6ded2b99e2c17a10e  third_party/stockfish/stockfish-js-v19.0.1-source.tar.gz
61e7af4bb97d51eeeb25d322916f86513b5cd3a827ce189c98c6e31946f99e5b  third_party/stockfish/nn-61e7af4bb97d.nnue
