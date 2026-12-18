export default () => ({
    app: {
        backendUrl:
            process.env.BACKEND_PUBLIC_URL ||
            (process.env.RAILWAY_PUBLIC_DOMAIN
                ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
                : ''),
        frontendUrl:
            process.env.FRONTEND_URL || 'https://finance-front-zeta.vercel.app',
    },
    jwt: {
        secret: process.env.JWT_SECRET,
        accessTokenTtl: process.env.JWT_ACCESS_TOKEN_TTL || '1h',
        refreshTokenTtlDays: parseInt(
            process.env.JWT_REFRESH_TOKEN_TTL_DAYS || '3',
            10,
        ),
    },
    connections: {
        secret: process.env.CONNECTIONS_SECRET || process.env.JWT_SECRET,
    },
    push: {
        publicKey: process.env.VAPID_PUBLIC_KEY ?? '',
        privateKey: process.env.VAPID_PRIVATE_KEY ?? '',
        subject:
            [process.env.VAPID_SUBJECT, process.env.FRONTEND_URL].find(
                (value) => value && /^(https:|mailto:)/.test(value),
            ) ?? 'https://finance-front-zeta.vercel.app',
    },
    admin: {
        apiKey: process.env.ADMIN_API_KEY ?? '',
    },
    database: {
        connectionString: process.env.MONGO_URL,
    },
    testAccount: {
        enabled: process.env.TEST_ACCOUNT_ENABLED !== 'false',
        name: process.env.TEST_ACCOUNT_NAME || 'admin',
        email: process.env.TEST_ACCOUNT_EMAIL || 'admin@admin.com',
        password: process.env.TEST_ACCOUNT_PASSWORD || 'ChangeMe123',
    },
    nodemailer: {
        host: process.env.NODEMAILER_HOST,
        port: process.env.NODEMAILER_PORT,
        user: process.env.NODEMAILER_USER,
        pass: process.env.NODEMAILER_PASS,
    },
    google: {
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackUrl: process.env.GOOGLE_CALLBACK_URL,
    },
});
