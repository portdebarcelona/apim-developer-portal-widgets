import {createApp} from "vue"
import {createDataApiClient} from "../../shared/data-api/client"
import {portalContextProvider} from "../../shared/data-api/context"
import App from "./components/app/index.vue"
const origin = new URL(window.location.href).origin
const getContext = portalContextProvider(origin)
createApp(App).provide("dataApiClient", createDataApiClient(getContext, origin)).provide("getPortalContext", getContext).mount("#root")
