declare module 'react-modal' {
  import type { ComponentType, ReactNode } from 'react'

  /** Props used by the diary's existing react-modal integration. */
  interface DiaryModalProps {
    isOpen: boolean
    onRequestClose?: () => void
    contentLabel?: string
    children?: ReactNode
  }

  const Modal: ComponentType<DiaryModalProps>
  export default Modal
}
