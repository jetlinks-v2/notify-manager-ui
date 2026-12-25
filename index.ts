import { defineAsyncComponent } from 'vue'
import type { RegistryAction } from '@jetlinks-web-core/types/module'
import { getModuleRoutesMap } from '@jetlinks-web/utils'
import { moduleRegistry } from '@jetlinks-web-core/utils/module-registry'
import registerSetting from './register'
import { resolveNotificationChannel } from './views/system/MessageNotification/shared/catalog'
import { name } from './package.json'
import { registerNotificationHelpPoints } from './documentHelpPoints'

const routerModules = import.meta.glob('./views/**/index.vue')

const getAsyncRoutesMap = () => getModuleRoutesMap(routerModules)

const getExtraRoutesMap = () => ({})

const getComponents = () => ({})

// 延迟加载通知表单与模板预览，不要求调用页具备通知中心的菜单和管理权限。
const providerConfig = defineAsyncComponent(() => import('./views/system/MessageNotification/ProviderConfig.vue'))
const getRegisterComponents = (): RegistryAction[] => [
  ['sms', 'aliyunSms'], ['email', 'embedded'],
].map(([type, provider]) => ({
  targetPage: 'notification-config', targetModule: type, code: provider, component: providerConfig,
  extraOptions: { labelKey: resolveNotificationChannel(type, provider)?.labelKey },
}))

const getCoreRouteOverrides = () => []

// 与产品列表一致，由项目布局提供唯一的内容面板。
const getContentPanelOverrides = () => ({})

const register = () => {
  moduleRegistry.register(name, registerSetting)
  registerNotificationHelpPoints()
}

export default {
  getAsyncRoutesMap,
  getExtraRoutesMap,
  getComponents,
  getRegisterComponents,
  getCoreRouteOverrides,
  getContentPanelOverrides,
  register
}
