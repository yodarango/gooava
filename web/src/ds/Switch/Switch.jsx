// styles
import "./Switch.css";

export const Switch = ({
  disabled = false,
  checked = false,
  onChange,
  primary,
  secondary,
  danger,
  warning,
  success,
  color,
  className = "",
  ariaLabel,
}) => {
  const handleToggle = (event) => {
    if (!disabled && onChange) {
      onChange(event.target.checked);
    }
  };

  // Build className for color variants and thumb
  let switchClassName = `custom-switch ${checked ? "checked" : ""} ${
    disabled ? "disabled" : ""
  } ${className}`;

  let thumbClassName = `custom-switch-thumb`;

  if (primary) {
    switchClassName += " switch-primary";
    thumbClassName += " switch-primary-thumb";
  } else if (secondary) {
    switchClassName += " switch-secondary";
    thumbClassName += " switch-secondary-thumb";
  } else if (danger) {
    switchClassName += " switch-danger";
    thumbClassName += " switch-danger-thumb";
  } else if (warning) {
    switchClassName += " switch-warning";
    thumbClassName += " switch-warning-thumb";
  } else if (success) {
    switchClassName += " switch-success";
    thumbClassName += " switch-success-thumb";
  }

  // Handle custom color prop
  const customStyle = color ? { "--switch-custom-color": color } : {};

  return (
    <div
      className={switchClassName}
      style={customStyle}
    >
      <div className='custom-switch-track'></div>
      <div className={thumbClassName}></div>
      <input
        type='checkbox'
        role='switch'
        aria-label={ariaLabel}
        className='custom-switch-input'
        checked={checked}
        onChange={handleToggle}
        disabled={disabled}
      />
    </div>
  );
};
