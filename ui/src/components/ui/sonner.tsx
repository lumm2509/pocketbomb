import { Toaster as Sonner, type ToasterProps } from "sonner"

import { useTheme } from "@/providers/theme-provider"

const Toaster = (props: ToasterProps) => {
  const { value } = useTheme()

  return (
    <Sonner
      theme={value}
      position="bottom-center"
      toastOptions={{
        classNames: {
          toast: "!bg-[#1a1a1a] !text-white !border-none !rounded-lg !text-[13px] !shadow-lg",
          description: "!text-neutral-300",
          error: "!bg-[#c70a24]",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
