<script setup lang="ts">
import {onMounted, onBeforeUnmount, ref} from 'vue';
import {askForSecrets, type Secrets} from '@azure/api-management-custom-widgets-tools';
import {AvailabilityController, isHome, type Availability} from '../../availability';
import {AvailabilityError} from '../../data-api/client';
import '../../styles/app.css';

const state = ref<Availability>({kind: 'Loading'});
const home = ref(false);
const origin = new URL(window.location.href).origin;
// At most one SDK request is outstanding even if the parent never responds.
// It is cleared on settlement; resolved contexts/tokens are not cached.
let pending: Promise<Secrets> | undefined;
const controller = new AvailabilityController(async () => {
  pending ??= askForSecrets('app').finally(() => { pending = undefined; });
  const context = await pending;
  if (context.parentLocation?.origin !== origin) throw new AvailabilityError('context');
  home.value = isHome(context.parentLocation.href, origin);
  return context;
}, origin, next => { state.value = next; });
let interval: ReturnType<typeof setInterval> | undefined;
const refresh = () => { void controller.refresh(); };
const visible = () => { if (document.visibilityState === 'visible') refresh(); };
onMounted(() => {
  refresh();
  interval = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
  window.addEventListener('focus', refresh);
  window.addEventListener('hashchange', refresh);
  document.addEventListener('visibilitychange', visible);
});
onBeforeUnmount(() => {
  clearInterval(interval); controller.dispose();
  window.removeEventListener('focus', refresh);
  window.removeEventListener('hashchange', refresh);
  document.removeEventListener('visibilitychange', visible);
});
</script>

<template>
  <div class="auth-info-container" :data-state="state.kind">
    <div v-if="home && state.kind === 'NoApis'" class="info-card">
      <div class="info-icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="10" /><path d="M12 16v-4m0-4h.01" />
        </svg>
      </div>
      <div class="info-content">
        <h4 class="info-title">Información Importante:</h4>
        <p class="info-text"> Aunque hayas iniciado sesión correctamente, el acceso a las APIs y a sus funcionalidades está sujeto a autorización. </p>
        <p class="info-text"> Para poder visualizar, probar o consumir una API, es necesario disponer de los permisos adecuados. </p>
        <p class="info-text"><button class="request-btn" disabled title="No disponible en este momento">Solicitar acceso</button></p>
      </div>
    </div>
  </div>
</template>
