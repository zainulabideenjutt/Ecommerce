// FR-S.3: the current delivery rule, plus the open-parcel promise (FR-R.1) and COD on wider screens.
export function AnnouncementBar({
  deliveryMessage,
  openParcel,
  cod,
}: {
  deliveryMessage: string;
  openParcel: string;
  cod?: string | null;
}) {
  return (
    <div className="bg-inverse text-inverse-foreground dark:bg-surface dark:text-muted-foreground">
      <p className="mx-auto h-8 max-w-7xl truncate px-3 text-center text-[0.6875rem] leading-8 font-medium tracking-wide lg:px-6 lg:text-xs lg:font-normal">
        <span>{deliveryMessage.replace(/\.$/, "")}</span>
        {openParcel ? <span className="hidden sm:inline"> · {openParcel.replace(/\.$/, "")}</span> : null}
        {cod ? <span className="hidden md:inline"> · {cod}</span> : null}
      </p>
    </div>
  );
}
