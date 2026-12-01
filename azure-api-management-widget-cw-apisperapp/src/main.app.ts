import {createApp} from "vue"
import {portalContextProvider} from "../../shared/data-api/context"
import {createDataApiClient} from "../../shared/data-api/client"
import App from "./components/app/index.vue"
const client = createDataApiClient(portalContextProvider(new URL(window.location.href).origin), new URL(window.location.href).origin)
createApp(App).provide("dataApiClient", client).mount("#root")
