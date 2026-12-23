package pages

// OAuth2 server hosted pages view data.
//
// Every flow form submits the opaque AuthState handle and the CSRF token
// as hidden fields (see [Form]).
//
// The same data is served as JSON to the apps that render their own pages
// (see [core.OAuth2ServerConfig.PagesURL]).

// Error defines a failed step.
//
// Code is stable and it is the one to be used by apps and translations.
type Error struct {
	Code    string `json:"code"`
	Message string `json:"message"`

	// Fields holds the validation error code of each rejected field (if any).
	Fields map[string]string `json:"fields,omitempty"`
}

// String returns the text shown on the hosted pages.
func (e *Error) String() string {
	return e.Message
}

// Form defines the common hidden fields of the hosted pages forms.
type Form struct {
	AuthState string `json:"authState"`
	CSRF      string `json:"csrf"`
}

// Client defines the OAuth2 client info shown on the hosted pages.
type Client struct {
	Name string `json:"clientName"`
	Logo string `json:"clientLogo,omitempty"`
}

// Provider defines a single upstream OAuth2 provider sign-in link.
type Provider struct {
	Name        string `json:"name"`
	DisplayName string `json:"displayName"`
	URL         string `json:"url"`
}

// LoginPage defines the "oauth2/login" page data.
type LoginPage struct {
	Form
	Client

	Error  *Error `json:"error,omitempty"`
	Notice string `json:"notice,omitempty"`

	// password
	PasswordAction string `json:"passwordAction,omitempty"`
	IdentityLabel  string `json:"identityLabel"`
	LoginHint      string `json:"loginHint,omitempty"`

	// otp
	OTPAction string `json:"otpAction,omitempty"`

	// oauth2
	Providers []Provider `json:"providers,omitempty"`

	// links
	SignupURL              string `json:"signupURL,omitempty"`
	PasswordResetURL       string `json:"passwordResetURL,omitempty"`
	VerificationRequestURL string `json:"verificationRequestURL,omitempty"`
}

// HasMethods reports whether at least one sign-in method is available.
func (p LoginPage) HasMethods() bool {
	return p.PasswordAction != "" || p.OTPAction != "" || len(p.Providers) > 0
}

// OTPPage defines the "oauth2/otp" (one-time code entry) page data.
type OTPPage struct {
	Form
	Client

	Error    *Error `json:"error,omitempty"`
	Action   string `json:"action,omitempty"`
	BackURL  string `json:"backURL"`
	SentInfo string `json:"sentInfo,omitempty"`
}

// MFAPage defines the "oauth2/mfa" (additional factor) page data.
type MFAPage struct {
	Form
	Client

	Error     *Error `json:"error,omitempty"`
	UserLabel string `json:"userLabel,omitempty"`

	PasswordAction string     `json:"passwordAction,omitempty"`
	OTPAction      string     `json:"otpAction,omitempty"`
	Providers      []Provider `json:"providers,omitempty"`
}

// HasMethods reports whether at least one additional factor method is available.
func (p MFAPage) HasMethods() bool {
	return p.PasswordAction != "" || p.OTPAction != "" || len(p.Providers) > 0
}

// ConsentPage defines the "oauth2/consent" page data.
type ConsentPage struct {
	Form
	Client

	Action    string   `json:"action,omitempty"`
	UserLabel string   `json:"userLabel,omitempty"`
	Scopes    []string `json:"scopes"`
}

// SignupPage defines the "oauth2/signup" page data.
type SignupPage struct {
	Form
	Client

	Error    *Error `json:"error,omitempty"`
	Action   string `json:"action,omitempty"`
	Email    string `json:"email,omitempty"`
	LoginURL string `json:"loginURL,omitempty"`
}

// PasswordResetPage defines the "oauth2/password_reset" (request) page data.
type PasswordResetPage struct {
	Form

	Error    *Error `json:"error,omitempty"`
	Notice   string `json:"notice,omitempty"`
	Action   string `json:"action,omitempty"`
	Email    string `json:"email,omitempty"`
	LoginURL string `json:"loginURL,omitempty"`
}

// TokenFormPage defines the data of the account confirmation pages
// that submit a mail token ("oauth2/password_reset_confirm",
// "oauth2/verify_email" and "oauth2/email_change_confirm").
type TokenFormPage struct {
	CSRF string `json:"csrf"`

	Error  *Error `json:"error,omitempty"`
	Action string `json:"action,omitempty"`
	Token  string `json:"token"`
	Email  string `json:"email,omitempty"`
}

// MessagePage defines the "oauth2/message" page data.
type MessagePage struct {
	// Code is the stable identifier of the message.
	Code string `json:"code"`

	Heading   string `json:"heading"`
	Message   string `json:"message"`
	ErrorCode string `json:"errorCode,omitempty"`

	// optional link
	LinkURL   string `json:"linkURL,omitempty"`
	LinkLabel string `json:"linkLabel,omitempty"`

	// optional confirmation form
	Action      string            `json:"action,omitempty"`
	ActionLabel string            `json:"actionLabel,omitempty"`
	CSRF        string            `json:"csrf"`
	Params      map[string]string `json:"params,omitempty"`
}
