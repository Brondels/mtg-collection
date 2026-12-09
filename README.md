# MTG Collection

Публичная галерея коллекции Magic: The Gathering. Карты и цены загружаются напрямую из Supabase.

## Просмотр
После включения GitHub Pages через Settings → Pages → Deploy from a branch → main / (root) сайт будет доступен по адресу https://brondels.github.io/mtg-collection/.

## Администрирование
Для входа владельца требуется создать пользователя в Supabase Authentication и связать его UUID с public.collection_owner. Права на запись проверяются серверной функцией и RLS.

Резервные копии JSON не хранить в публичном репозитории. Не добавлять сюда пароли и secret/service_role ключи: в config.js находится только публичный ключ Supabase.
