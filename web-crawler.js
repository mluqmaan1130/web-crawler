const puppeteer = require('puppeteer');
const fs = require('fs');
(async (baseUrl) => {
    if (!baseUrl) {
        console.error('Usage: node web-crawler.js <site-url>');
        process.exit(1);
    }
    // Import p-limit for concurrency control
    const pLimit = await import('p-limit').then(module => module.default);
    const launchOptions = {
        args: ['--disable-gpu', '--disable-setuid-sandbox', '--no-sandbox', '--no-zygote', '--incognito']
    };
    // Use CHROME_PATH when provided, otherwise fall back to Puppeteer's bundled browser.
    if (process.env.CHROME_PATH) launchOptions.executablePath = process.env.CHROME_PATH;
    const browser = await puppeteer.launch(launchOptions);
    const page = await browser.newPage();
    // Set navigation timeout to 30 seconds
    await page.setDefaultNavigationTimeout(30000);
    await page.goto(baseUrl);

    const errorLogs = [];

    // Capture console errors
    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            const errorMessage = msg.text();
            if (!errorMessage.includes('net::ERR_CERT_AUTHORITY_INVALID')) {
                errorLogs.push(`Console Error at ${page.url()}: ${errorMessage}`);
            }
        }
    });

    // Extract links from the page
    const allLinks = new Map();
    const extractLinks = async (url) => {
        try {
            await page.goto(url);
            const links = await page.evaluate(() => {
                return Array.from(document.querySelectorAll('a')).map(anchor => anchor.href);
            });
            links.forEach(link => {
                if (!link.startsWith('mailto:')) {
                    allLinks.set(link, url);
                }
            });
        } catch (error) {
            const parentUrl = new URL(url);
            parentUrl.pathname = parentUrl.pathname.substring(0, parentUrl.pathname.lastIndexOf('/'));
            const errorMessage = `Failed to navigate to ${url} (source: ${parentUrl}): ${error.message}`;
            console.error(errorMessage);
            errorLogs.push(errorMessage);  // Log the error
        }
    };

    // Track visited links to avoid duplicates
    const visitedLinks = new Set();

    // Recursively validate and extract links
    const validateAndExtractLinks = async (url) => {
        const urlObj = new URL(url);
        if (visitedLinks.has(url) || urlObj.hostname !== new URL(baseUrl).hostname) return;
        visitedLinks.add(url);

        try {
            await page.goto(url);
            const links = await page.evaluate(() => {
                return Array.from(document.querySelectorAll('a')).map(anchor => anchor.href);
            });
            links.forEach(link => {
                if (!link.startsWith('mailto:')) {
                    allLinks.set(link, url);
                }
            });

            for (const link of links) {
                await validateAndExtractLinks(link);
            }
        } catch (error) {
            const parentUrl = new URL(url);
            parentUrl.pathname = parentUrl.pathname.substring(0, parentUrl.pathname.lastIndexOf('/'));
            const errorMessage = `Failed to navigate to ${url} (source: ${parentUrl}): ${error.message}`;
            console.error(errorMessage);
            errorLogs.push(errorMessage);  // Log the error
        }
    };

    // Start link validation and extraction from the base URL
    await validateAndExtractLinks(baseUrl);

    // console.log('All Extracted Links:', Array.from(allLinks.entries()));

    // Validate links and categorize them by status
    const okLinks = [];
    const errorLinks = [];
    // List of links to ignore for non-200 status
    const ignoreErrorLinks = [
        'https://x.com/deriv_uae?s=21',
        'https://www.facebook.com/share/14szkmxt4a4/?mibextid=wwXIfr',
        'https://docs.google.com/document/d/1AoX0qsXVazYN_nbkdcBnjkvhhM79s8r7m9zzm0mBh84/edit?tab=t.0#heading=h.thol6dwkuly3'
    ];

    // Substrings to skip validation for
    const ignoreErrorSubstrings = [
        'staging-app.deriv.ae/uae/',
        'twitter.com/',
        'www.facebook.com/',
        'www.congress.gov/',
        'www.bloomberg.com',
        'www.arabictrader.com/',
        'node-role.kubernetes.io/',
        'docs.google.com/document/',
        'rt.cpan.org/Public/Bug/',
        'webassembly.org/docs/',
        'rt.cpan.org/Public/',
        'www.iea.org/reports/',
        'www.nytimes.com/2025/',
        'www.morningstar.com/bonds/',
        'www.electricperspectives.com/bidgely-flywheel-effect/',
        'www.globalcompliancenews.com/',
        'www.globenewswire.com/'
    ];

    // Limit concurrent link validations to 50
    const limit = pLimit(50);
    const linkStatus = await Promise.all(Array.from(allLinks.keys()).map(link => limit(async () => {
        // Skip validation if link matches any ignoreErrorSubstrings
        if (ignoreErrorSubstrings.some(substr => link.includes(substr))) {
            return; // Do not validate or add to okLinks/errorLinks
        }
        try {
            const response = await fetch(link);
            const status = response.status;
            
            // LinkedIn-specific logic
            if (link.includes('linkedin.com') && (status === 200 || status === 999 || status === 429)) {
                okLinks.push(link);  // Treat LinkedIn links with status 999, 429, or 200 as OK
            } else if (status === 200) {
                okLinks.push(link);  // Any other link with status 200 is also OK
            } else {
                if (!ignoreErrorLinks.includes(link)) {
                    console.error(`Request to ${link} returned status ${status}`);
                    errorLinks.push({ link, status });  // Non-200 status is categorized as an ERROR
                }
            }
        } catch (error) {
            if (!ignoreErrorLinks.includes(link)) {
                console.error(`Request to ${link} failed with error: ${error.message}`);
                errorLinks.push({ link, status: 'Error' });  // Handle failed fetch requests
            }
        }
    })));

    // Ensure all English links have corresponding language links
    const languages = ['ar']; // Add more language codes as needed
    const englishLinks = Array.from(allLinks.keys()).filter(link => {
        const urlObj = new URL(link);
        return link.startsWith(baseUrl) && !languages.some(lang => urlObj.pathname.startsWith(`/${lang}`));
    });

    englishLinks.forEach(link => {
        if (link.includes('?chat=intercom')) return;
        const urlObj = new URL(link);

        languages.forEach(lang => {
            // Prevent double language prefix
            const langPath = urlObj.pathname.startsWith(`/${lang}/`)
                ? urlObj.pathname
                : `/${lang}${urlObj.pathname}`;

            let langLink = `${urlObj.origin}${langPath}`;
            if (langLink === `${urlObj.origin}/${lang}/`) {
                langLink = `${urlObj.origin}/${lang}`;
            }

            if (!allLinks.has(langLink)) {
                console.error(`Version of ${link} not found in language ${lang}: ${langLink}`);
                errorLinks.push({ link: langLink, status: `Not Found in ${lang}` });
            }
        });
    });


    // Filter errorLinks for output: ignore specified substrings for non-200 status
    const filteredErrorLinks = errorLinks.filter(({ link, status }) => {
        if (status === 200) return true; // Shouldn't happen, but keep for safety
        // Only filter for non-200 status (not language missing, etc.)
        if (typeof status === 'number' && status !== 200) {
            return !ignoreErrorSubstrings.some(substr => link.includes(substr));
        }
        return true;
    });

    // Prepare output content for the report in the requested order
    const outputContent = [
        'Links with Errors (non-200 or failed fetch):\n',
        ...filteredErrorLinks.map(({ link, status }) => `- ${link}: ${status} (ERROR)`),
        '\nConsole Errors and Navigation Errors:\n',
        ...errorLogs.map(error => `- ${error}`),
        '\nAll Extracted Links (Only for reference skip review of this section):\n',
        ...Array.from(allLinks.entries()).map(([link, source]) => `- ${source} (extracted: ${link})`)
    ].join('\n');

    // Write output to file
    const outputFilePath = 'site_audit_report.txt';
    fs.writeFileSync(outputFilePath, outputContent);
    console.log(`Output written to ${outputFilePath}`);

    // Close the browser
    await browser.close();

    // Exit with a non-zero status code if there are any errors
    if (errorLinks.length > 0 || errorLogs.length > 0) {
        console.error('Errors detected. Exiting with status code 1.');
        process.exit(1);
    }
})(process.argv[2]);
