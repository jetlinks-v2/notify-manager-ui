import type { HomeAgentPageField } from '@jetlinks-web-core/layout/components/AiChat/homeAgentContracts'
import { notificationStates } from './catalog'
import type { NotificationPageName } from './navigation'

/** Only static help and visible controls belong here, never a configuration, draft or history row. */
export function notificationPageFields(
  page: NotificationPageName,
  t: (key: string) => string,
  visible: { members?: boolean; preview?: boolean; variables?: boolean } = {},
): HomeAgentPageField[] {
  const section = t(`messageNotification.${page}.title`)
  if (page === 'channels') {
    const fields = [{ section, name: t('messageNotification.channels.navigation'), description: t('messageNotification.help.channel') }]
    if (visible.members) {
      fields.push({ section, name: t('messageNotification.members.section'), description: t('messageNotification.members.sectionHelp') })
    }
    return fields
  }
  if (page === 'templates') {
    const fields = [{ section, name: t('messageNotification.templates.templatePicker'), description: t('messageNotification.help.template') }]
    if (visible.preview) {
      fields.push({ section, name: t('messageNotification.templates.preview'), description: t('messageNotification.help.preview') })
    }
    if (visible.variables) {
      fields.push({ section, name: t('messageNotification.templates.visual.availableVariables'), description: t('messageNotification.help.variables') })
    }
    return fields
  }
  return [
    { section, name: t('messageNotification.records.field.receiver'), description: t('messageNotification.help.receiver') },
    {
      section,
      name: t('messageNotification.records.field.state'),
      description: t('messageNotification.help.state'),
      options: notificationStates.map(state => t(`messageNotification.records.state.${state}`)),
    },
  ]
}
