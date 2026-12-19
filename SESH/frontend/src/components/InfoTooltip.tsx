// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

interface InfoTooltipProps {
  title: string
  body: string
}

export function InfoTooltip({ title, body }: InfoTooltipProps) {
  return (
    <span className="infoTooltipWrap" tabIndex={0} aria-label={`${title}: ${body}`}>
      <span className="infoIcon" aria-hidden="true">
        i
      </span>
      <span className="infoPopover" role="tooltip">
        <strong className="infoPopoverTitle">{title}</strong>
        <span className="infoPopoverBody">{body}</span>
      </span>
    </span>
  )
}
