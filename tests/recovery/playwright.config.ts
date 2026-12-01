import {defineConfig} from '@playwright/test';
const widget=process.env.RECOVERY_WIDGET || 'apislist';
if(!['apislist','apisperapp','prodbygroups'].includes(widget))throw Error('Unexpected fixture widget');
export default defineConfig({testDir:'.',testMatch:widget+'.spec.ts',workers:1,use:{baseURL:'http://127.0.0.1:3178',headless:true,trace:'off',screenshot:'off'},
 webServer:{command:`npm run preview --prefix ../../azure-api-management-widget-cw-${widget} -- --host 127.0.0.1 --port 3178 --strictPort`,url:'http://127.0.0.1:3178',reuseExistingServer:false}});
