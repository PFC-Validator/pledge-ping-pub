import App from '@/App.vue';
import i18n from '@/plugins/i18n';
import '@/style.css';
import { createApp } from 'vue';
import { createPinia } from 'pinia';

import router from './router';

// Create vue app
const app = createApp(App);
// Use plugins
app.use(i18n);
app.use(createPinia());
app.use(router);
// Mount vue app
app.mount('#app');


