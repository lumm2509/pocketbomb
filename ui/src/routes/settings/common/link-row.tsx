import { CopyButton } from "@/components/common/copy-button"
import { SectionRow } from "@/components/common/section"

export const LinkRow = ({ label, url }: { label: string; url: string }) => (
  <SectionRow
    title={label}
    value={
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs break-all hover:underline">
        {url}
      </a>
    }
    actions={<CopyButton content={url} />}
  />
)
